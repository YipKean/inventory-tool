import type { InventoryDimension } from "@/modules/catalog/domain/units";
import {
	lockInventoryItems,
	postStocktakeInventory,
	type InventoryPostingResult,
} from "@/modules/inventory/application/posting";
import { ExactDecimal } from "@/modules/inventory/domain/decimal";
import type { InventoryPostingLineInput } from "@/modules/inventory/domain/posting";
import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import {
	normalizeStocktakeCount,
	valuePositiveStocktakeVariance,
	type NormalizedStocktakeCount,
	type StocktakeCountInput,
} from "@/modules/stocktakes/domain/stocktake";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type CreateStocktakeInput = Readonly<{
	shopId: string;
	type: "cycle" | "full";
	reason?: string | null;
	countedAt: string;
	lines: readonly StocktakeCountInput[];
}>;

export type FinalizeStocktakeInput = Readonly<{
	shopId: string;
	stocktakeId: string;
	commandId: string;
	idempotencyKey: string;
	finalizedAt?: string;
}>;

type StocktakeRow = {
	id: string;
	organization_id: string;
	shop_id: string;
	type: "cycle" | "full";
	state: "draft" | "finalized";
	reason: string | null;
	counted_at: Date;
	posting_command_id: string | null;
	posting_idempotency_key: string | null;
	inventory_transaction_id: string | null;
	finalized_at: Date | null;
};

type StocktakeLineRow = {
	id: string;
	stock_item_id: string;
	dimension: InventoryDimension;
	expected_base_quantity: string;
	expected_balance_version: string;
	counted_quantity: string;
	counted_unit_code: string;
	counted_base_quantity: string;
	variance: string;
	explicit_inventory_value: string | null;
	valuation_confirmed: boolean;
};

export class StocktakeDraftError extends Error {
	readonly code = "stocktake_draft_invalid";

	constructor( message: string ) {
		super( message );
		this.name = "StocktakeDraftError";
	}
}

export class StocktakeNotFoundError extends Error {
	readonly code = "stocktake_not_found";

	constructor() {
		super( "The stocktake was not found in the authoritative shop context." );
		this.name = "StocktakeNotFoundError";
	}
}

export class StaleStocktakeError extends Error {
	readonly code = "stocktake_stale";

	constructor( readonly staleStockItemIds: readonly string[] ) {
		super( "The complete stocktake is stale and was not finalized." );
		this.name = "StaleStocktakeError";
	}
}

export class StocktakeFinalizationConflictError extends Error {
	readonly code = "stocktake_finalization_conflict";

	constructor() {
		super( "The stocktake was already finalized using a different command." );
		this.name = "StocktakeFinalizationConflictError";
	}
}

function normalizeOptionalText( value: string | null | undefined ) {
	if ( value === undefined || value === null ) {
		return null;
	}

	const normalized = value.trim();

	if ( !normalized ) {
		return null;
	}

	if ( normalized.length > 2_000 ) {
		throw new StocktakeDraftError( "The stocktake reason is too long." );
	}

	return normalized;
}

function normalizeTimestamp( value: string, fieldName: string ) {
	const timestamp = new Date( value );

	if ( Number.isNaN( timestamp.getTime() ) ) {
		throw new StocktakeDraftError( `${fieldName} must be a valid timestamp.` );
	}

	return timestamp.toISOString();
}

async function findStocktake(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	stocktakeId: string,
	forUpdate = false,
) {
	const result = await transaction.query<StocktakeRow>(
		`SELECT * FROM stocktakes
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3
		 ${forUpdate ? "FOR UPDATE" : ""}`,
		[organizationId, shopId, stocktakeId],
	);
	const stocktake = result.rows[0];

	if ( !stocktake ) {
		throw new StocktakeNotFoundError();
	}

	return stocktake;
}

async function stocktakeLines( transaction: ScopedTransaction, stocktakeId: string ) {
	const result = await transaction.query<StocktakeLineRow>(
		`SELECT
			id,
			stock_item_id,
			dimension,
			expected_base_quantity::text,
			expected_balance_version::text,
			counted_quantity::text,
			counted_unit_code,
			counted_base_quantity::text,
			variance::text,
			explicit_inventory_value::text,
			valuation_confirmed
		 FROM stocktake_lines
		 WHERE stocktake_id = $1
		 ORDER BY stock_item_id`,
		[stocktakeId],
	);

	return result.rows;
}

async function normalizeNewLines(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	stocktakeType: "cycle" | "full",
	lines: readonly StocktakeCountInput[],
) {
	if ( lines.length === 0 ) {
		throw new StocktakeDraftError( "A stocktake requires at least one counted line." );
	}

	const stockItemIds = lines.map( ( line ) => line.stockItemId );

	if ( new Set( stockItemIds ).size !== stockItemIds.length ) {
		throw new StocktakeDraftError( "A stocktake can contain only one count per stock item." );
	}

	if ( stocktakeType === "full" ) {
		const activeItems = await transaction.query<{ id: string }>(
			`SELECT id FROM stock_items
			 WHERE organization_id = $1
			 AND shop_id = $2
			 AND archived_at IS NULL
			 ORDER BY id`,
			[organizationId, shopId],
		);
		const provided = new Set( stockItemIds );

		if (
			activeItems.rows.length !== provided.size ||
			activeItems.rows.some( ( item ) => !provided.has( item.id ) )
		) {
			throw new StocktakeDraftError(
				"A full stocktake must count every active item in the authoritative shop.",
			);
		}
	}

	const items = await transaction.query<{
		id: string;
		dimension: InventoryDimension;
		quantity: string;
		balance_version: string;
	}>(
		`SELECT
			si.id,
			si.dimension,
			COALESCE(ib.quantity, 0)::text AS quantity,
			COALESCE(ib.version, 0)::text AS balance_version
		 FROM stock_items si
		 LEFT JOIN inventory_balances ib ON ib.stock_item_id = si.id
		 WHERE si.organization_id = $1
		 AND si.shop_id = $2
		 AND si.id = ANY($3::uuid[])
		 AND si.archived_at IS NULL`,
		[organizationId, shopId, stockItemIds],
	);

	if ( items.rows.length !== stockItemIds.length ) {
		throw new StocktakeDraftError( "Every counted item must be active in the shop." );
	}

	const context = new Map( items.rows.map( ( item ) => [item.id, item] ) );

	return lines.map( ( line ) => {
		const item = context.get( line.stockItemId );

		if ( !item ) {
			throw new StocktakeDraftError( "The counted item is unavailable." );
		}

		return normalizeStocktakeCount( line, {
			dimension: item.dimension,
			expectedBaseQuantity: item.quantity,
			expectedBalanceVersion: Number( item.balance_version ),
		} );
	} );
}

async function insertCountLines(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	stocktakeId: string,
	countedAt: string,
	lines: readonly NormalizedStocktakeCount[],
) {
	for ( const line of lines ) {
		await transaction.query(
			`INSERT INTO stocktake_lines (
				organization_id, shop_id, stocktake_id, stock_item_id, dimension,
				expected_base_quantity, expected_balance_version, counted_quantity,
				counted_unit_code, counted_base_quantity, variance, explicit_inventory_value,
				valuation_confirmed, counted_by_user_id, counted_at
			 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
			[
				actor.organizationId,
				shopId,
				stocktakeId,
				line.stockItemId,
				line.dimension,
				line.expectedBaseQuantity,
				line.expectedBalanceVersion,
				line.countedQuantity,
				line.countedUnitCode,
				line.countedBaseQuantity,
				line.variance,
				line.explicitInventoryValue,
				line.valuationConfirmed,
				actor.userId,
				countedAt,
			],
		);
	}
}

export async function createStocktakeDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: CreateStocktakeInput,
) {
	assertActorCan( actor, "enterStocktakeCount", input.shopId );
	const countedAt = normalizeTimestamp( input.countedAt, "countedAt" );
	const lines = await normalizeNewLines(
		transaction,
		actor.organizationId,
		input.shopId,
		input.type,
		input.lines,
	);
	const result = await transaction.query<StocktakeRow>(
		`INSERT INTO stocktakes (
			organization_id, shop_id, type, reason, counted_at, created_by_user_id
		 ) VALUES ($1, $2, $3, $4, $5, $6)
		 RETURNING *`,
		[
			actor.organizationId,
			input.shopId,
			input.type,
			normalizeOptionalText( input.reason ),
			countedAt,
			actor.userId,
		],
	);
	const stocktake = result.rows[0];

	if ( !stocktake ) {
		throw new StocktakeDraftError( "The stocktake draft could not be created." );
	}

	await insertCountLines( transaction, actor, input.shopId, stocktake.id, countedAt, lines );
	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'stocktake.created', 'stocktake', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			stocktake.id,
			JSON.stringify( { shopId: input.shopId, type: input.type, lineCount: lines.length } ),
		],
	);

	return { stocktake, lines };
}

export async function updateStocktakeCount(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: Readonly<{
		shopId: string;
		stocktakeId: string;
		line: StocktakeCountInput;
		countedAt?: string;
	}>,
) {
	assertActorCan( actor, "enterStocktakeCount", input.shopId );
	const stocktake = await findStocktake(
		transaction,
		actor.organizationId,
		input.shopId,
		input.stocktakeId,
		true,
	);

	if ( stocktake.state !== "draft" ) {
		throw new StocktakeDraftError( "A finalized stocktake cannot be edited." );
	}

	const current = await transaction.query<StocktakeLineRow>(
		`SELECT
			id, stock_item_id, dimension, expected_base_quantity::text,
			expected_balance_version::text, counted_quantity::text, counted_unit_code,
			counted_base_quantity::text, variance::text, explicit_inventory_value::text,
			valuation_confirmed
		 FROM stocktake_lines
		 WHERE stocktake_id = $1 AND stock_item_id = $2`,
		[input.stocktakeId, input.line.stockItemId],
	);
	const line = current.rows[0];

	if ( !line ) {
		throw new StocktakeDraftError( "The stocktake line was not found." );
	}

	const normalized = normalizeStocktakeCount( input.line, {
		dimension: line.dimension,
		expectedBaseQuantity: line.expected_base_quantity,
		expectedBalanceVersion: Number( line.expected_balance_version ),
	} );
	const countedAt = normalizeTimestamp( input.countedAt ?? new Date().toISOString(), "countedAt" );
	await transaction.query(
		`UPDATE stocktake_lines SET
			counted_quantity = $3,
			counted_unit_code = $4,
			counted_base_quantity = $5,
			variance = $6,
			explicit_inventory_value = $7,
			valuation_confirmed = $8,
			counted_by_user_id = $9,
			counted_at = $10,
			updated_at = now()
		 WHERE stocktake_id = $1 AND stock_item_id = $2`,
		[
			input.stocktakeId,
			input.line.stockItemId,
			normalized.countedQuantity,
			normalized.countedUnitCode,
			normalized.countedBaseQuantity,
			normalized.variance,
			normalized.explicitInventoryValue,
			normalized.valuationConfirmed,
			actor.userId,
			countedAt,
		],
	);

	return normalized;
}

async function completedStocktakePosting(
	transaction: ScopedTransaction,
	organizationId: string,
	idempotencyKey: string,
) {
	const result = await transaction.query<{ result: InventoryPostingResult }>(
		`SELECT result FROM idempotency_records
		 WHERE organization_id = $1
		 AND idempotency_key = $2
		 AND status = 'completed'`,
		[organizationId, idempotencyKey],
	);

	if ( !result.rows[0] ) {
		throw new StocktakeFinalizationConflictError();
	}

	return result.rows[0].result;
}

export async function finalizeStocktake(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: FinalizeStocktakeInput,
) {
	assertActorCan( actor, "finalizeStocktake", input.shopId );
	const stocktake = await findStocktake(
		transaction,
		actor.organizationId,
		input.shopId,
		input.stocktakeId,
		true,
	);

	if ( stocktake.state === "finalized" ) {
		if (
			stocktake.posting_command_id !== input.commandId ||
			stocktake.posting_idempotency_key !== input.idempotencyKey
		) {
			throw new StocktakeFinalizationConflictError();
		}

		return {
			stocktakeId: stocktake.id,
			posting: await completedStocktakePosting(
				transaction,
				actor.organizationId,
				input.idempotencyKey,
			),
		};
	}

	const lines = await stocktakeLines( transaction, stocktake.id );

	if ( lines.length === 0 ) {
		throw new StocktakeDraftError( "A stocktake requires at least one counted line." );
	}

	const itemIds = lines.map( ( line ) => line.stock_item_id );
	const balances = await lockInventoryItems( transaction, actor, input.shopId, itemIds );
	const staleStockItemIds = lines
		.filter(
			( line ) => balances.get( line.stock_item_id )?.version !== Number( line.expected_balance_version ),
		)
		.map( ( line ) => line.stock_item_id );

	if ( staleStockItemIds.length > 0 ) {
		throw new StaleStocktakeError( staleStockItemIds );
	}

	const postingLines = lines.flatMap<InventoryPostingLineInput>( ( line ) => {
		const variance = new ExactDecimal( line.variance );

		if ( variance.isZero() ) {
			return [];
		}

		if ( variance.isNegative() ) {
			return [
				{
					stockItemId: line.stock_item_id,
					quantityDelta: line.variance,
					inventoryValueDelta: null,
				},
			];
		}

		const current = balances.get( line.stock_item_id );

		if ( !current ) {
			throw new StocktakeDraftError( "The current stocktake balance is unavailable." );
		}

		return [
			{
				stockItemId: line.stock_item_id,
				quantityDelta: line.variance,
				inventoryValueDelta: valuePositiveStocktakeVariance(
					line.variance,
					current.average_unit_cost,
					line.explicit_inventory_value,
					line.valuation_confirmed,
				),
			},
		];
	} );
	const finalizedAt = normalizeTimestamp(
		input.finalizedAt ?? new Date().toISOString(),
		"finalizedAt",
	);
	const posting = await postStocktakeInventory( transaction, actor, {
		commandId: input.commandId,
		idempotencyKey: input.idempotencyKey,
		shopId: input.shopId,
		sourceId: stocktake.id,
		effectiveAt: finalizedAt,
		lines: postingLines,
	} );
	await transaction.query(
		`UPDATE stocktakes SET
			state = 'finalized',
			finalized_by_user_id = $4,
			finalized_at = $5,
			posting_command_id = $6,
			posting_idempotency_key = $7,
			inventory_transaction_id = $8,
			updated_at = $5
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3`,
		[
			actor.organizationId,
			input.shopId,
			stocktake.id,
			actor.userId,
			finalizedAt,
			input.commandId,
			input.idempotencyKey,
			posting.transactionId,
		],
	);
	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'stocktake.finalized', 'stocktake', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			stocktake.id,
			JSON.stringify( {
				shopId: input.shopId,
				transactionId: posting.transactionId,
				movementCount: postingLines.length,
			} ),
		],
	);

	return { stocktakeId: stocktake.id, posting };
}

export async function getStocktake(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	stocktakeId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );
	const stocktake = await findStocktake( transaction, actor.organizationId, shopId, stocktakeId );

	return { stocktake, lines: await stocktakeLines( transaction, stocktakeId ) };
}

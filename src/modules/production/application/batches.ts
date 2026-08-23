import type { InventoryDimension } from "@/modules/catalog/domain/units";
import { applyMaterialTransfer } from "@/modules/inventory/domain/material-transfer";
import {
	postMaterialTransferInventory,
	type InventoryPostingResult,
} from "@/modules/inventory/application/posting";
import {
	NegativeInventoryError,
	UnknownInventoryCostError,
	type InventoryBalanceState,
} from "@/modules/inventory/domain/valuation";
import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import {
	normalizeProductionQuantity,
	type NormalizedProductionQuantity,
	type ProductionQuantityInput,
} from "@/modules/production/domain/batch";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type ProductionBatchDraftInput = Readonly<{
	shopId: string;
	producedAt: string;
	notes?: string | null;
	output: ProductionQuantityInput;
	inputs: readonly ProductionQuantityInput[];
}>;

export type PostProductionBatchInput = Readonly<{
	shopId: string;
	productionBatchId: string;
	commandId: string;
	idempotencyKey: string;
	postedAt?: string;
}>;

type ProductionBatchRow = {
	id: string;
	organization_id: string;
	shop_id: string;
	state: "draft" | "posted";
	output_stock_item_id: string;
	output_dimension: InventoryDimension;
	output_quantity: string;
	output_unit_code: string;
	output_base_quantity: string;
	notes: string | null;
	produced_at: Date;
	posting_command_id: string | null;
	posting_idempotency_key: string | null;
	inventory_transaction_id: string | null;
};

export type ProductionBatchInputRow = {
	id: string;
	stock_item_id: string;
	stock_item_name: string;
	dimension: InventoryDimension;
	quantity: string;
	unit_code: string;
	base_quantity: string;
};

export class ProductionBatchDraftError extends Error {
	readonly code = "production_batch_invalid";

	constructor( message: string ) {
		super( message );
		this.name = "ProductionBatchDraftError";
	}
}

export class ProductionBatchNotFoundError extends Error {
	readonly code = "production_batch_not_found";

	constructor() {
		super( "The production batch was not found in the authoritative shop context." );
		this.name = "ProductionBatchNotFoundError";
	}
}

export class ProductionBatchPostingConflictError extends Error {
	readonly code = "production_batch_posting_conflict";

	constructor() {
		super( "The production batch was already posted using a different command." );
		this.name = "ProductionBatchPostingConflictError";
	}
}

function normalizeOptionalText( value: string | null | undefined, maximumLength: number ) {
	if ( value === undefined || value === null ) {
		return null;
	}

	const normalized = value.trim();

	if ( !normalized ) {
		return null;
	}

	if ( normalized.length > maximumLength ) {
		throw new ProductionBatchDraftError( "A production batch field exceeds its maximum length." );
	}

	return normalized;
}

function normalizeTimestamp( value: string, fieldName: string ) {
	const timestamp = new Date( value );

	if ( Number.isNaN( timestamp.getTime() ) ) {
		throw new ProductionBatchDraftError( `${fieldName} must be a valid timestamp.` );
	}

	return timestamp.toISOString();
}

async function findProductionBatch(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	productionBatchId: string,
	forUpdate = false,
) {
	const result = await transaction.query<ProductionBatchRow>(
		`SELECT * FROM production_batches
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3
		 ${forUpdate ? "FOR UPDATE" : ""}`,
		[organizationId, shopId, productionBatchId],
	);
	const batch = result.rows[0];

	if ( !batch ) {
		throw new ProductionBatchNotFoundError();
	}

	return batch;
}

async function normalizeDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: ProductionBatchDraftInput,
) {
	if ( input.inputs.length === 0 ) {
		throw new ProductionBatchDraftError( "A production batch requires at least one input." );
	}

	const inputIds = input.inputs.map( ( line ) => line.stockItemId );

	if ( new Set( inputIds ).size !== inputIds.length ) {
		throw new ProductionBatchDraftError( "A production batch can use each input only once." );
	}

	if ( inputIds.includes( input.output.stockItemId ) ) {
		throw new ProductionBatchDraftError( "The output must differ from every input." );
	}

	const stockItemIds = [...inputIds, input.output.stockItemId];
	const items = await transaction.query<{
		id: string;
		dimension: InventoryDimension;
	}>(
		`SELECT id, dimension FROM stock_items
		 WHERE organization_id = $1 AND shop_id = $2
		 AND id = ANY($3::uuid[]) AND archived_at IS NULL`,
		[actor.organizationId, input.shopId, stockItemIds],
	);

	if ( items.rows.length !== stockItemIds.length ) {
		throw new ProductionBatchDraftError(
			"Every production item must be active in the authoritative shop.",
		);
	}

	const dimensionById = new Map( items.rows.map( ( item ) => [item.id, item.dimension] ) );
	const normalize = ( line: ProductionQuantityInput ) => {
		const dimension = dimensionById.get( line.stockItemId );

		if ( !dimension ) {
			throw new ProductionBatchDraftError( "The production item dimension is unavailable." );
		}

		return normalizeProductionQuantity( line, dimension );
	};

	return {
		producedAt: normalizeTimestamp( input.producedAt, "producedAt" ),
		notes: normalizeOptionalText( input.notes, 2_000 ),
		output: normalize( input.output ),
		inputs: input.inputs.map( normalize ).sort( ( left, right ) =>
			left.stockItemId.localeCompare( right.stockItemId ),
		),
	};
}

async function insertInputs(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	productionBatchId: string,
	inputs: readonly NormalizedProductionQuantity[],
) {
	for ( const input of inputs ) {
		await transaction.query(
			`INSERT INTO production_batch_inputs (
				organization_id, shop_id, production_batch_id, stock_item_id,
				dimension, quantity, unit_code, base_quantity
			 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
			[
				actor.organizationId,
				shopId,
				productionBatchId,
				input.stockItemId,
				input.dimension,
				input.quantity,
				input.unitCode,
				input.baseQuantity,
			],
		);
	}
}

async function productionInputs( transaction: ScopedTransaction, productionBatchId: string ) {
	const result = await transaction.query<ProductionBatchInputRow>(
		`SELECT pbi.id, pbi.stock_item_id, si.name AS stock_item_name,
			pbi.dimension, pbi.quantity::text, pbi.unit_code, pbi.base_quantity::text
		 FROM production_batch_inputs pbi
		 JOIN stock_items si ON si.id = pbi.stock_item_id
		 WHERE pbi.production_batch_id = $1
		 ORDER BY lower(si.name), pbi.stock_item_id`,
		[productionBatchId],
	);

	if ( result.rows.length === 0 ) {
		throw new ProductionBatchDraftError( "A production batch requires at least one input." );
	}

	return result.rows;
}

async function productionEstimate(
	transaction: ScopedTransaction,
	batch: ProductionBatchRow,
	inputs: readonly ProductionBatchInputRow[],
) {
	const stockItemIds = [...inputs.map( ( input ) => input.stock_item_id ), batch.output_stock_item_id];
	const balances = await transaction.query<{
		stock_item_id: string;
		quantity: string;
		inventory_value: string | null;
		average_unit_cost: string | null;
		version: number;
	}>(
		`SELECT si.id AS stock_item_id,
			COALESCE(ib.quantity, 0)::text AS quantity,
			(CASE WHEN ib.stock_item_id IS NULL THEN 0::numeric ELSE ib.inventory_value END)::text
				AS inventory_value,
			ib.average_unit_cost::text,
			COALESCE(ib.version, 0)::integer AS version
		 FROM stock_items si
		 LEFT JOIN inventory_balances ib ON ib.stock_item_id = si.id
		 WHERE si.id = ANY($1::uuid[])`,
		[stockItemIds],
	);
	const balanceById = new Map(
		balances.rows.map( ( balance ) => [balance.stock_item_id, balance] ),
	);
	const state = ( stockItemId: string ): InventoryBalanceState => {
		const balance = balanceById.get( stockItemId );

		if ( !balance ) {
			throw new ProductionBatchDraftError( "The production item balance is unavailable." );
		}

		return {
			quantity: balance.quantity,
			inventoryValue: balance.inventory_value,
			averageUnitCost: balance.average_unit_cost,
			version: balance.version,
		};
	};

	try {
		const estimate = applyMaterialTransfer(
			inputs.map( ( input ) => ( {
				stockItemId: input.stock_item_id,
				quantity: input.base_quantity,
				balance: state( input.stock_item_id ),
			} ) ),
			{
				stockItemId: batch.output_stock_item_id,
				quantity: batch.output_base_quantity,
				balance: state( batch.output_stock_item_id ),
			},
		);

		return {
			status: "ready" as const,
			inventoryValue: estimate.inventoryValue,
			outputUnitCost: estimate.output.valued.unitCostSnapshot,
		};
	} catch ( error ) {
		if ( error instanceof NegativeInventoryError ) {
			return { status: "insufficient_stock" as const, inventoryValue: null, outputUnitCost: null };
		}

		if ( error instanceof UnknownInventoryCostError ) {
			return { status: "unknown_cost" as const, inventoryValue: null, outputUnitCost: null };
		}

		throw error;
	}
}

export async function createProductionBatchDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: ProductionBatchDraftInput,
) {
	assertActorCan( actor, "produceStock", input.shopId );
	const normalized = await normalizeDraft( transaction, actor, input );
	const result = await transaction.query<ProductionBatchRow>(
		`INSERT INTO production_batches (
			organization_id, shop_id, output_stock_item_id, output_dimension,
			output_quantity, output_unit_code, output_base_quantity,
			notes, produced_at, created_by_user_id
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		 RETURNING *`,
		[
			actor.organizationId,
			input.shopId,
			normalized.output.stockItemId,
			normalized.output.dimension,
			normalized.output.quantity,
			normalized.output.unitCode,
			normalized.output.baseQuantity,
			normalized.notes,
			normalized.producedAt,
			actor.userId,
		],
	);
	const batch = result.rows[0];

	if ( !batch ) {
		throw new ProductionBatchDraftError( "The production batch could not be created." );
	}

	await insertInputs( transaction, actor, input.shopId, batch.id, normalized.inputs );
	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'production.created', 'production_batch', $3, $4::jsonb)`,
		[actor.organizationId, actor.userId, batch.id, JSON.stringify( { shopId: input.shopId } )],
	);

	return { batch, inputs: normalized.inputs };
}

export async function updateProductionBatchDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: ProductionBatchDraftInput & Readonly<{ productionBatchId: string }>,
) {
	assertActorCan( actor, "produceStock", input.shopId );
	const current = await findProductionBatch(
		transaction,
		actor.organizationId,
		input.shopId,
		input.productionBatchId,
		true,
	);

	if ( current.state !== "draft" ) {
		throw new ProductionBatchDraftError( "A posted production batch cannot be edited." );
	}

	const normalized = await normalizeDraft( transaction, actor, input );
	await transaction.query( "DELETE FROM production_batch_inputs WHERE production_batch_id = $1", [
		input.productionBatchId,
	] );
	await transaction.query(
		`UPDATE production_batches SET
			output_stock_item_id = $4, output_dimension = $5, output_quantity = $6,
			output_unit_code = $7, output_base_quantity = $8, notes = $9,
			produced_at = $10, updated_at = now()
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3`,
		[
			actor.organizationId,
			input.shopId,
			input.productionBatchId,
			normalized.output.stockItemId,
			normalized.output.dimension,
			normalized.output.quantity,
			normalized.output.unitCode,
			normalized.output.baseQuantity,
			normalized.notes,
			normalized.producedAt,
		],
	);
	await insertInputs( transaction, actor, input.shopId, input.productionBatchId, normalized.inputs );

	return { productionBatchId: input.productionBatchId, inputs: normalized.inputs };
}

export async function deleteProductionBatchDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	productionBatchId: string,
) {
	assertActorCan( actor, "produceStock", shopId );
	const current = await findProductionBatch(
		transaction,
		actor.organizationId,
		shopId,
		productionBatchId,
		true,
	);

	if ( current.state !== "draft" ) {
		throw new ProductionBatchDraftError( "A posted production batch cannot be deleted." );
	}

	await transaction.query( "DELETE FROM production_batches WHERE id = $1", [productionBatchId] );
}

export async function postProductionBatch(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: PostProductionBatchInput,
): Promise<{ productionBatchId: string; posting: InventoryPostingResult }> {
	assertActorCan( actor, "produceStock", input.shopId );
	const batch = await findProductionBatch(
		transaction,
		actor.organizationId,
		input.shopId,
		input.productionBatchId,
		true,
	);

	if (
		batch.state === "posted" &&
		( batch.posting_command_id !== input.commandId ||
			batch.posting_idempotency_key !== input.idempotencyKey )
	) {
		throw new ProductionBatchPostingConflictError();
	}

	const inputs = await productionInputs( transaction, batch.id );
	const posting = await postMaterialTransferInventory( transaction, actor, {
		commandId: input.commandId,
		idempotencyKey: input.idempotencyKey,
		shopId: input.shopId,
		sourceType: "production_batch",
		sourceId: batch.id,
		effectiveAt: batch.produced_at.toISOString(),
		inputs: inputs.map( ( line ) => ( {
			stockItemId: line.stock_item_id,
			quantity: line.base_quantity,
		} ) ),
		output: {
			stockItemId: batch.output_stock_item_id,
			quantity: batch.output_base_quantity,
		},
	} );

	if ( batch.state === "posted" ) {
		return { productionBatchId: batch.id, posting };
	}

	const postedAt = normalizeTimestamp( input.postedAt ?? new Date().toISOString(), "postedAt" );
	await transaction.query(
		`UPDATE production_batches SET
			state = 'posted', posted_by_user_id = $4, posted_at = $5,
			posting_command_id = $6, posting_idempotency_key = $7,
			inventory_transaction_id = $8, updated_at = $5
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3`,
		[
			actor.organizationId,
			input.shopId,
			batch.id,
			actor.userId,
			postedAt,
			input.commandId,
			input.idempotencyKey,
			posting.transactionId,
		],
	);
	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'production.posted', 'production_batch', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			batch.id,
			JSON.stringify( { shopId: input.shopId, transactionId: posting.transactionId } ),
		],
	);

	return { productionBatchId: batch.id, posting };
}

export async function listProductionBatches(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );

	return transaction.query<{
		id: string;
		state: "draft" | "posted";
		output_stock_item_name: string;
		output_quantity: string;
		output_unit_code: string;
		produced_at: Date;
	}>(
		`SELECT pb.id, pb.state, si.name AS output_stock_item_name,
			pb.output_quantity::text, pb.output_unit_code, pb.produced_at
		 FROM production_batches pb
		 JOIN stock_items si ON si.id = pb.output_stock_item_id
		 WHERE pb.organization_id = $1 AND pb.shop_id = $2
		 ORDER BY pb.produced_at DESC, pb.id DESC`,
		[actor.organizationId, shopId],
	);
}

export async function getProductionBatch(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	productionBatchId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );
	const batch = await findProductionBatch(
		transaction,
		actor.organizationId,
		shopId,
		productionBatchId,
	);
	const inputs = await productionInputs( transaction, batch.id );
	const output = await transaction.query<{ stock_item_name: string }>(
		"SELECT name AS stock_item_name FROM stock_items WHERE id = $1",
		[batch.output_stock_item_id],
	);
	const postedValue = batch.inventory_transaction_id
		? await transaction.query<{ inventory_value: string | null; unit_cost: string | null }>(
			`SELECT inventory_value_delta::text AS inventory_value,
				unit_cost_snapshot::text AS unit_cost
			 FROM inventory_movements
			 WHERE transaction_id = $1 AND stock_item_id = $2`,
			[batch.inventory_transaction_id, batch.output_stock_item_id],
		)
		: null;

	return {
		batch,
		inputs,
		outputStockItemName: output.rows[0]?.stock_item_name ?? batch.output_stock_item_id,
		estimate:
			batch.state === "draft"
				? await productionEstimate( transaction, batch, inputs )
				: {
					status: "posted" as const,
					inventoryValue: postedValue?.rows[0]?.inventory_value ?? null,
					outputUnitCost: postedValue?.rows[0]?.unit_cost ?? null,
				},
	};
}

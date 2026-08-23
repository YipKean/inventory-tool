import {
	fingerprintMaterialTransferPostingCommand,
	fingerprintPostingCommand,
	normalizeMaterialTransferPostingCommand,
	normalizePostingCommand,
	normalizeStocktakePostingCommand,
	type InventoryPostingCommand,
	type MaterialTransferPostingCommand,
	type NormalizedInventoryPostingCommand,
	type StocktakeInventoryPostingCommand,
} from "@/modules/inventory/domain/posting";
import { applyMaterialTransfer } from "@/modules/inventory/domain/material-transfer";
import {
	applyInventoryDelta,
	type ValuedMovement,
	type InventoryBalanceState,
} from "@/modules/inventory/domain/valuation";
import {
	assertActorCan,
	type ActorAuthorizationContext,
	type Permission,
} from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type InventoryPostingResult = Readonly<{
	transactionId: string;
	commandId: string;
	idempotencyKey: string;
	balances: readonly Readonly<{
		stockItemId: string;
		quantity: string;
		inventoryValue: string | null;
		averageUnitCost: string | null;
		version: number;
	}>[];
}>;

type IdempotencyRow = {
	request_fingerprint: string;
	status: "claimed" | "completed";
	result: InventoryPostingResult | null;
};

export type LockedInventoryBalance = {
	stock_item_id: string;
	quantity: string;
	inventory_value: string | null;
	average_unit_cost: string | null;
	version: number;
};

export class IdempotencyConflictError extends Error {
	readonly code = "idempotency_conflict";

	constructor() {
		super( "The idempotency key was already used for a different request." );
		this.name = "IdempotencyConflictError";
	}
}

export class CommandConflictError extends Error {
	readonly code = "command_conflict";

	constructor() {
		super( "The command ID was already used by another posting request." );
		this.name = "CommandConflictError";
	}
}

export class PostingStockItemError extends Error {
	readonly code = "posting_stock_item_invalid";

	constructor() {
		super( "Every posting item must exist, be active, and belong to the authoritative shop." );
		this.name = "PostingStockItemError";
	}
}

function isUniqueViolation( error: unknown ) {
	return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

async function claimIdempotency(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	command: Pick<
		NormalizedInventoryPostingCommand,
		"shopId" | "idempotencyKey" | "commandId"
	>,
	fingerprint: string,
) {
	try {
		await transaction.query(
			`INSERT INTO idempotency_records (
				organization_id, shop_id, idempotency_key, command_id, request_fingerprint
			 ) VALUES ($1, $2, $3, $4, $5)
			 ON CONFLICT (organization_id, idempotency_key) DO NOTHING`,
			[
				actor.organizationId,
				command.shopId,
				command.idempotencyKey,
				command.commandId,
				fingerprint,
			],
		);
	} catch ( error ) {
		if ( isUniqueViolation( error ) ) {
			throw new CommandConflictError();
		}

		throw error;
	}

	const record = await transaction.query<IdempotencyRow>(
		`SELECT request_fingerprint, status, result
		 FROM idempotency_records
		 WHERE organization_id = $1 AND idempotency_key = $2
		 FOR UPDATE`,
		[actor.organizationId, command.idempotencyKey],
	);
	const claimed = record.rows[0];

	if ( !claimed ) {
		throw new IdempotencyConflictError();
	}

	if ( claimed.request_fingerprint !== fingerprint ) {
		throw new IdempotencyConflictError();
	}

	if ( claimed.status === "completed" && claimed.result ) {
		return claimed.result;
	}

	return null;
}

type ValuedPostingLine = Readonly<{
	stockItemId: string;
	sequence: number;
	previousVersion: number;
	valued: ValuedMovement;
}>;

function balanceState( current: LockedInventoryBalance ): InventoryBalanceState {
	return {
		quantity: current.quantity,
		inventoryValue: current.inventory_value,
		averageUnitCost: current.average_unit_cost,
		version: current.version,
	};
}

function valueStandardLines(
	command: NormalizedInventoryPostingCommand,
	currentBalances: ReadonlyMap<string, LockedInventoryBalance>,
): ValuedPostingLine[] {
	return command.lines.map( ( line, sequence ) => {
		const current = currentBalances.get( line.stockItemId );

		if ( !current ) {
			throw new PostingStockItemError();
		}

		return {
			stockItemId: line.stockItemId,
			sequence,
			previousVersion: current.version,
			valued: applyInventoryDelta(
				balanceState( current ),
				line.quantityDelta,
				line.inventoryValueDelta,
			),
		};
	} );
}

function valueMaterialTransferLines(
	command: NormalizedInventoryPostingCommand,
	currentBalances: ReadonlyMap<string, LockedInventoryBalance>,
	outputStockItemId: string,
): ValuedPostingLine[] {
	const outputLine = command.lines.find( ( line ) => line.stockItemId === outputStockItemId );
	const outputBalance = currentBalances.get( outputStockItemId );

	if ( !outputLine || !outputBalance ) {
		throw new PostingStockItemError();
	}

	const inputLines = command.lines.filter( ( line ) => line.stockItemId !== outputStockItemId );
	const transfer = applyMaterialTransfer(
		inputLines.map( ( line ) => {
			const current = currentBalances.get( line.stockItemId );

			if ( !current ) {
				throw new PostingStockItemError();
			}

			return {
				stockItemId: line.stockItemId,
				quantity: line.quantityDelta.slice( 1 ),
				balance: balanceState( current ),
			};
		} ),
		{
			stockItemId: outputLine.stockItemId,
			quantity: outputLine.quantityDelta,
			balance: balanceState( outputBalance ),
		},
	);
	const inputValues = new Map(
		transfer.inputs.map( ( line ) => [line.stockItemId, line.valued] ),
	);

	return command.lines.map( ( line, sequence ) => {
		const current = currentBalances.get( line.stockItemId );
		const valued =
			line.stockItemId === outputStockItemId
				? transfer.output.valued
				: inputValues.get( line.stockItemId );

		if ( !current || !valued ) {
			throw new PostingStockItemError();
		}

		return {
			stockItemId: line.stockItemId,
			sequence,
			previousVersion: current.version,
			valued,
		};
	} );
}

export async function lockInventoryItems(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	stockItemIds: readonly string[],
) {
	for ( const stockItemId of stockItemIds ) {
		await transaction.query( "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
			`inventory:${actor.organizationId}:${shopId}:${stockItemId}`,
		] );
	}

	const items = await transaction.query<{ id: string }>(
		`SELECT id
		 FROM stock_items
		 WHERE organization_id = $1
		 AND shop_id = $2
		 AND id = ANY($3::uuid[])
		 AND archived_at IS NULL
		 ORDER BY id`,
		[actor.organizationId, shopId, stockItemIds],
	);

	if ( items.rows.length !== stockItemIds.length ) {
		throw new PostingStockItemError();
	}

	for ( const stockItemId of stockItemIds ) {
		await transaction.query(
			`INSERT INTO inventory_balances (organization_id, shop_id, stock_item_id)
			 VALUES ($1, $2, $3)
			 ON CONFLICT (stock_item_id) DO NOTHING`,
			[actor.organizationId, shopId, stockItemId],
		);
	}

	const balances = await transaction.query<LockedInventoryBalance>(
		`SELECT
			stock_item_id,
			quantity::text,
			inventory_value::text,
			average_unit_cost::text,
			version::integer
		 FROM inventory_balances
		 WHERE organization_id = $1
		 AND shop_id = $2
		 AND stock_item_id = ANY($3::uuid[])
		 ORDER BY stock_item_id
		 FOR UPDATE`,
		[actor.organizationId, shopId, stockItemIds],
	);

	if ( balances.rows.length !== stockItemIds.length ) {
		throw new PostingStockItemError();
	}

	return new Map( balances.rows.map( ( balance ) => [balance.stock_item_id, balance] ) );
}

async function postNormalizedInventory(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	command: NormalizedInventoryPostingCommand,
	permission: Permission,
	fingerprint: string,
	materialOutputStockItemId?: string,
): Promise<InventoryPostingResult> {
	assertActorCan( actor, permission, command.shopId );
	const completed = await claimIdempotency( transaction, actor, command, fingerprint );

	if ( completed ) {
		return completed;
	}

	const stockItemIds = command.lines.map( ( line ) => line.stockItemId );
	const currentBalances = await lockInventoryItems(
		transaction,
		actor,
		command.shopId,
		stockItemIds,
	);
	const valuedLines = materialOutputStockItemId
		? valueMaterialTransferLines( command, currentBalances, materialOutputStockItemId )
		: valueStandardLines( command, currentBalances );
	const insertedTransaction = await transaction.query<{ id: string }>(
		`INSERT INTO inventory_transactions (
			organization_id,
			shop_id,
			command_id,
			idempotency_key,
			source_type,
			source_id,
			actor_user_id,
			effective_at
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		 RETURNING id`,
		[
			actor.organizationId,
			command.shopId,
			command.commandId,
			command.idempotencyKey,
			command.sourceType,
			command.sourceId,
			actor.userId,
			command.effectiveAt,
		],
	);
	const transactionId = insertedTransaction.rows[0]?.id;

	if ( !transactionId ) {
		throw new PostingStockItemError();
	}

	for ( const line of valuedLines ) {
		await transaction.query(
			`INSERT INTO inventory_movements (
				transaction_id,
				command_id,
				source_type,
				source_id,
				sequence,
				organization_id,
				shop_id,
				stock_item_id,
				quantity_delta,
				inventory_value_delta,
				unit_cost_snapshot,
				actor_user_id,
				effective_at
			 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
			[
				transactionId,
				command.commandId,
				command.sourceType,
				command.sourceId,
				line.sequence,
				actor.organizationId,
				command.shopId,
				line.stockItemId,
				line.valued.quantityDelta,
				line.valued.inventoryValueDelta,
				line.valued.unitCostSnapshot,
				actor.userId,
				command.effectiveAt,
			],
		);
		const updated = await transaction.query(
			`UPDATE inventory_balances
			 SET
				quantity = $4,
				inventory_value = $5,
				average_unit_cost = $6,
				version = $7,
				updated_at = now()
			 WHERE organization_id = $1
			 AND shop_id = $2
			 AND stock_item_id = $3
			 AND version = $8`,
			[
				actor.organizationId,
				command.shopId,
				line.stockItemId,
				line.valued.balance.quantity,
				line.valued.balance.inventoryValue,
				line.valued.balance.averageUnitCost,
				line.valued.balance.version,
				line.previousVersion,
			],
		);

		if ( updated.rowCount !== 1 ) {
			throw new PostingStockItemError();
		}
	}

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'inventory.posted', 'inventory_transaction', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			transactionId,
			JSON.stringify( {
				shopId: command.shopId,
				commandId: command.commandId,
				sourceType: command.sourceType,
				sourceId: command.sourceId,
				movementCount: valuedLines.length,
			} ),
		],
	);

	const result: InventoryPostingResult = {
		transactionId,
		commandId: command.commandId,
		idempotencyKey: command.idempotencyKey,
		balances: valuedLines.map( ( line ) => ( {
			stockItemId: line.stockItemId,
			quantity: line.valued.balance.quantity,
			inventoryValue: line.valued.balance.inventoryValue,
			averageUnitCost: line.valued.balance.averageUnitCost,
			version: line.valued.balance.version,
		} ) ),
	};
	const completion = await transaction.query(
		`UPDATE idempotency_records
		 SET status = 'completed', transaction_id = $3, result = $4::jsonb, updated_at = now()
		 WHERE organization_id = $1
		 AND idempotency_key = $2
		 AND status = 'claimed'`,
		[actor.organizationId, command.idempotencyKey, transactionId, JSON.stringify( result )],
	);

	if ( completion.rowCount !== 1 ) {
		throw new IdempotencyConflictError();
	}

	return result;
}

export async function postInventory(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: InventoryPostingCommand,
) {
	const command = normalizePostingCommand( input );

	return postNormalizedInventory(
		transaction,
		actor,
		command,
		"receiveStock",
		fingerprintPostingCommand( command ),
	);
}

export async function postStocktakeInventory(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: StocktakeInventoryPostingCommand,
) {
	const command = normalizeStocktakePostingCommand( input );

	return postNormalizedInventory(
		transaction,
		actor,
		command,
		"receiveStock",
		fingerprintPostingCommand( command ),
	);
}

export async function postMaterialTransferInventory(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: MaterialTransferPostingCommand,
) {
	const transfer = normalizeMaterialTransferPostingCommand( input );
	const command = normalizePostingCommand( {
		commandId: transfer.commandId,
		idempotencyKey: transfer.idempotencyKey,
		shopId: transfer.shopId,
		sourceType: transfer.sourceType,
		sourceId: transfer.sourceId,
		effectiveAt: transfer.effectiveAt,
		lines: [
			...transfer.inputs.map( ( line ) => ( {
				stockItemId: line.stockItemId,
				quantityDelta: `-${line.quantity}`,
				inventoryValueDelta: null,
			} ) ),
			{
				stockItemId: transfer.output.stockItemId,
				quantityDelta: transfer.output.quantity,
				inventoryValueDelta: "0",
			},
		],
	} );

	return postNormalizedInventory(
		transaction,
		actor,
		command,
		"produceStock",
		fingerprintMaterialTransferPostingCommand( transfer ),
		transfer.output.stockItemId,
	);
}

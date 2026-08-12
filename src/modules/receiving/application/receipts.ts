import {
	normalizeReceiptLine,
	type NormalizedReceiptLine,
	type ReceiptLineInput,
} from "@/modules/receiving/domain/receipt";
import {
	postInventory,
	type InventoryPostingResult,
} from "@/modules/inventory/application/posting";
import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import type { InventoryDimension } from "@/modules/catalog/domain/units";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type ReceiptDraftInput = Readonly<{
	shopId: string;
	supplier?: string | null;
	reference?: string | null;
	notes?: string | null;
	receivedAt: string;
	lines: readonly ReceiptLineInput[];
}>;

export type PostReceiptInput = Readonly<{
	shopId: string;
	receiptId: string;
	commandId: string;
	idempotencyKey: string;
	postedAt?: string;
}>;

type ReceiptRow = {
	id: string;
	organization_id: string;
	shop_id: string;
	state: "draft" | "posted";
	supplier: string | null;
	reference: string | null;
	notes: string | null;
	received_at: Date;
	posting_command_id: string | null;
	posting_idempotency_key: string | null;
	inventory_transaction_id: string | null;
};

export class ReceiptDraftError extends Error {
	readonly code = "receipt_draft_invalid";

	constructor( message: string ) {
		super( message );
		this.name = "ReceiptDraftError";
	}
}

export class ReceiptNotFoundError extends Error {
	readonly code = "receipt_not_found";

	constructor() {
		super( "The receipt was not found in the authoritative shop context." );
		this.name = "ReceiptNotFoundError";
	}
}

export class ReceiptPostingConflictError extends Error {
	readonly code = "receipt_posting_conflict";

	constructor() {
		super( "The receipt was already posted using a different command." );
		this.name = "ReceiptPostingConflictError";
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
		throw new ReceiptDraftError( "A receipt field exceeds its maximum length." );
	}

	return normalized;
}

function normalizeTimestamp( value: string, fieldName: string ) {
	const timestamp = new Date( value );

	if ( Number.isNaN( timestamp.getTime() ) ) {
		throw new ReceiptDraftError( `${fieldName} must be a valid timestamp.` );
	}

	return timestamp.toISOString();
}

async function findReceipt(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	receiptId: string,
	forUpdate = false,
) {
	const result = await transaction.query<ReceiptRow>(
		`SELECT * FROM stock_receipts
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3
		 ${forUpdate ? "FOR UPDATE" : ""}`,
		[organizationId, shopId, receiptId],
	);
	const receipt = result.rows[0];

	if ( !receipt ) {
		throw new ReceiptNotFoundError();
	}

	return receipt;
}

async function normalizeLines(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	lines: readonly ReceiptLineInput[],
) {
	if ( lines.length === 0 ) {
		throw new ReceiptDraftError( "A receipt requires at least one line." );
	}

	const stockItemIds = lines.map( ( line ) => line.stockItemId );

	if ( new Set( stockItemIds ).size !== stockItemIds.length ) {
		throw new ReceiptDraftError( "A receipt can contain only one line per stock item." );
	}

	const items = await transaction.query<{ id: string; dimension: InventoryDimension }>(
		`SELECT id, dimension
		 FROM stock_items
		 WHERE organization_id = $1
		 AND shop_id = $2
		 AND id = ANY($3::uuid[])
		 AND archived_at IS NULL`,
		[organizationId, shopId, stockItemIds],
	);

	if ( items.rows.length !== stockItemIds.length ) {
		throw new ReceiptDraftError( "Every receipt item must be active in the authoritative shop." );
	}

	const dimensions = new Map( items.rows.map( ( item ) => [item.id, item.dimension] ) );

	return lines.map( ( line ) => {
		const dimension = dimensions.get( line.stockItemId );

		if ( !dimension ) {
			throw new ReceiptDraftError( "The receipt item dimension is unavailable." );
		}

		return normalizeReceiptLine( line, dimension );
	} );
}

async function insertLines(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	receiptId: string,
	lines: readonly NormalizedReceiptLine[],
) {
	for ( const line of lines ) {
		await transaction.query(
			`INSERT INTO stock_receipt_lines (
				organization_id, shop_id, receipt_id, stock_item_id, dimension,
				pack_count, amount_per_pack, unit_code, price_per_pack,
				normalized_base_quantity, total_value
			 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
			[
				actor.organizationId,
				shopId,
				receiptId,
				line.stockItemId,
				line.dimension,
				line.packCount,
				line.amountPerPack,
				line.unitCode,
				line.pricePerPack,
				line.normalizedBaseQuantity,
				line.totalValue,
			],
		);
	}
}

async function receiptPostingLines( transaction: ScopedTransaction, receiptId: string ) {
	const result = await transaction.query<{
		stock_item_id: string;
		normalized_base_quantity: string;
		total_value: string;
	}>(
		`SELECT stock_item_id, normalized_base_quantity::text, total_value::text
		 FROM stock_receipt_lines
		 WHERE receipt_id = $1
		 ORDER BY stock_item_id`,
		[receiptId],
	);

	if ( result.rows.length === 0 ) {
		throw new ReceiptDraftError( "A receipt requires at least one line." );
	}

	return result.rows.map( ( line ) => ( {
		stockItemId: line.stock_item_id,
		quantityDelta: line.normalized_base_quantity,
		inventoryValueDelta: line.total_value,
	} ) );
}

export async function createReceiptDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: ReceiptDraftInput,
) {
	assertActorCan( actor, "receiveStock", input.shopId );
	const lines = await normalizeLines( transaction, actor.organizationId, input.shopId, input.lines );
	const receipt = await transaction.query<ReceiptRow>(
		`INSERT INTO stock_receipts (
			organization_id, shop_id, supplier, reference, notes, received_at, created_by_user_id
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7)
		 RETURNING *`,
		[
			actor.organizationId,
			input.shopId,
			normalizeOptionalText( input.supplier, 200 ),
			normalizeOptionalText( input.reference, 200 ),
			normalizeOptionalText( input.notes, 2_000 ),
			normalizeTimestamp( input.receivedAt, "receivedAt" ),
			actor.userId,
		],
	);
	const created = receipt.rows[0];

	if ( !created ) {
		throw new ReceiptDraftError( "The receipt draft could not be created." );
	}

	await insertLines( transaction, actor, input.shopId, created.id, lines );
	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'receipt.created', 'stock_receipt', $3, $4::jsonb)`,
		[actor.organizationId, actor.userId, created.id, JSON.stringify( { shopId: input.shopId } )],
	);

	return { receipt: created, lines };
}

export async function updateReceiptDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: ReceiptDraftInput & Readonly<{ receiptId: string }>,
) {
	assertActorCan( actor, "receiveStock", input.shopId );
	const current = await findReceipt(
		transaction,
		actor.organizationId,
		input.shopId,
		input.receiptId,
		true,
	);

	if ( current.state !== "draft" ) {
		throw new ReceiptDraftError( "A posted receipt cannot be edited." );
	}

	const lines = await normalizeLines( transaction, actor.organizationId, input.shopId, input.lines );
	await transaction.query(
		`UPDATE stock_receipts SET
			supplier = $4, reference = $5, notes = $6, received_at = $7, updated_at = now()
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3`,
		[
			actor.organizationId,
			input.shopId,
			input.receiptId,
			normalizeOptionalText( input.supplier, 200 ),
			normalizeOptionalText( input.reference, 200 ),
			normalizeOptionalText( input.notes, 2_000 ),
			normalizeTimestamp( input.receivedAt, "receivedAt" ),
		],
	);
	await transaction.query( "DELETE FROM stock_receipt_lines WHERE receipt_id = $1", [
		input.receiptId,
	] );
	await insertLines( transaction, actor, input.shopId, input.receiptId, lines );

	return { receiptId: input.receiptId, lines };
}

export async function deleteReceiptDraft(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	receiptId: string,
) {
	assertActorCan( actor, "receiveStock", shopId );
	const current = await findReceipt( transaction, actor.organizationId, shopId, receiptId, true );

	if ( current.state !== "draft" ) {
		throw new ReceiptDraftError( "A posted receipt cannot be deleted." );
	}

	await transaction.query( "DELETE FROM stock_receipts WHERE id = $1", [receiptId] );
}

export async function postReceipt(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: PostReceiptInput,
): Promise<{ receiptId: string; posting: InventoryPostingResult }> {
	assertActorCan( actor, "receiveStock", input.shopId );
	const receipt = await findReceipt(
		transaction,
		actor.organizationId,
		input.shopId,
		input.receiptId,
		true,
	);

	if (
		receipt.state === "posted" &&
		( receipt.posting_command_id !== input.commandId ||
			receipt.posting_idempotency_key !== input.idempotencyKey )
	) {
		throw new ReceiptPostingConflictError();
	}

	const lines = await receiptPostingLines( transaction, receipt.id );
	const posting = await postInventory( transaction, actor, {
		commandId: input.commandId,
		idempotencyKey: input.idempotencyKey,
		shopId: input.shopId,
		sourceType: "receipt",
		sourceId: receipt.id,
		effectiveAt: receipt.received_at.toISOString(),
		lines,
	} );

	if ( receipt.state === "posted" ) {
		return { receiptId: receipt.id, posting };
	}

	const postedAt = normalizeTimestamp( input.postedAt ?? new Date().toISOString(), "postedAt" );
	await transaction.query(
		`UPDATE stock_receipts SET
			state = 'posted',
			posted_by_user_id = $4,
			posted_at = $5,
			posting_command_id = $6,
			posting_idempotency_key = $7,
			inventory_transaction_id = $8,
			updated_at = $5
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3`,
		[
			actor.organizationId,
			input.shopId,
			receipt.id,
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
		 ) VALUES ($1, $2, 'receipt.posted', 'stock_receipt', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			receipt.id,
			JSON.stringify( { shopId: input.shopId, transactionId: posting.transactionId } ),
		],
	);

	return { receiptId: receipt.id, posting };
}

export async function getReceipt(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	receiptId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );
	const receipt = await findReceipt( transaction, actor.organizationId, shopId, receiptId );
	const lines = await transaction.query(
		"SELECT * FROM stock_receipt_lines WHERE receipt_id = $1 ORDER BY created_at, id",
		[receiptId],
	);

	return { receipt, lines: lines.rows };
}

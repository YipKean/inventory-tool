import {
	assertUnitDimension,
	canonicalUnitFor,
	convertToBase,
	type InventoryDimension,
} from "@/modules/catalog/domain/units";
import type { DecimalString } from "@/modules/inventory/domain/decimal";
import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

type ThresholdInput = Readonly<{
	quantity: DecimalString;
	unitCode: string;
}>;

export type CreateStockItemInput = Readonly<{
	shopId: string;
	name: string;
	sku?: string | null;
	description?: string | null;
	dimension: InventoryDimension;
	preferredDisplayUnitCode: string;
	lowStockThreshold?: ThresholdInput | null;
}>;

export type UpdateStockItemInput = Readonly<{
	shopId: string;
	stockItemId: string;
	name?: string;
	sku?: string | null;
	description?: string | null;
	preferredDisplayUnitCode?: string;
	lowStockThreshold?: ThresholdInput | null;
}>;

type StockItemRow = {
	id: string;
	organization_id: string;
	shop_id: string;
	family_id: string;
	name: string;
	sku: string | null;
	description: string | null;
	dimension: InventoryDimension;
	base_unit_code: string;
	preferred_display_unit_code: string;
	low_stock_threshold: string | null;
	archived_at: Date | null;
};

export class CatalogValidationError extends Error {
	readonly code = "catalog_validation_error";

	constructor( message: string ) {
		super( message );
		this.name = "CatalogValidationError";
	}
}

export class StockItemNotFoundError extends Error {
	readonly code = "stock_item_not_found";

	constructor() {
		super( "The stock item was not found in the authoritative shop context." );
		this.name = "StockItemNotFoundError";
	}
}

function normalizeRequiredText( value: string, fieldName: string ) {
	const normalized = value.trim();

	if ( !normalized || normalized.length > 200 ) {
		throw new CatalogValidationError( `${fieldName} is invalid.` );
	}

	return normalized;
}

function normalizeOptionalText( value: string | null | undefined, maximumLength: number ) {
	if ( value === null || value === undefined ) {
		return null;
	}

	const normalized = value.trim();

	if ( !normalized ) {
		return null;
	}

	if ( normalized.length > maximumLength ) {
		throw new CatalogValidationError( "A catalog field exceeds its maximum length." );
	}

	return normalized;
}

function normalizeThreshold(
	threshold: ThresholdInput | null | undefined,
	dimension: InventoryDimension,
) {
	if ( !threshold ) {
		return null;
	}

	return convertToBase( threshold.quantity, threshold.unitCode, dimension, { allowZero: true } );
}

async function findStockItem(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	stockItemId: string,
) {
	const result = await transaction.query<StockItemRow>(
		`SELECT
			id,
			organization_id,
			shop_id,
			family_id,
			name,
			sku,
			description,
			dimension,
			base_unit_code,
			preferred_display_unit_code,
			low_stock_threshold,
			archived_at
		 FROM stock_items
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3`,
		[organizationId, shopId, stockItemId],
	);

	if ( !result.rows[0] ) {
		throw new StockItemNotFoundError();
	}

	return result.rows[0];
}

function lockStockItem(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
	stockItemId: string,
) {
	return transaction.query( "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
		`inventory:${organizationId}:${shopId}:${stockItemId}`,
	] );
}

export async function createStockItem(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: CreateStockItemInput,
) {
	assertActorCan( actor, "manageCatalog", input.shopId );
	const shop = await transaction.query<{ id: string }>(
		"SELECT id FROM shops WHERE organization_id = $1 AND id = $2 AND archived_at IS NULL",
		[actor.organizationId, input.shopId],
	);

	if ( !shop.rows[0] ) {
		throw new CatalogValidationError( "The authoritative shop is unavailable." );
	}

	const name = normalizeRequiredText( input.name, "name" );
	const sku = normalizeOptionalText( input.sku, 100 );
	const description = normalizeOptionalText( input.description, 2_000 );
	const preferredUnit = assertUnitDimension( input.preferredDisplayUnitCode, input.dimension );
	const baseUnitCode = canonicalUnitFor( input.dimension );
	const lowStockThreshold = normalizeThreshold( input.lowStockThreshold, input.dimension );
	const family = await transaction.query<{ id: string }>(
		`INSERT INTO stock_item_families (
			organization_id, dimension, base_unit_code, created_by_user_id
		 ) VALUES ($1, $2, $3, $4)
		 RETURNING id`,
		[actor.organizationId, input.dimension, baseUnitCode, actor.userId],
	);
	const familyId = family.rows[0]?.id;

	if ( !familyId ) {
		throw new CatalogValidationError( "The stock-item family could not be created." );
	}

	const item = await transaction.query<StockItemRow>(
		`INSERT INTO stock_items (
			organization_id,
			shop_id,
			family_id,
			name,
			sku,
			description,
			dimension,
			base_unit_code,
			preferred_display_unit_code,
			low_stock_threshold,
			created_by_user_id
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
		 RETURNING *`,
		[
			actor.organizationId,
			input.shopId,
			familyId,
			name,
			sku,
			description,
			input.dimension,
			baseUnitCode,
			preferredUnit.code,
			lowStockThreshold,
			actor.userId,
		],
	);
	const stockItem = item.rows[0];

	if ( !stockItem ) {
		throw new CatalogValidationError( "The stock item could not be created." );
	}

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'stock_item.created', 'stock_item', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			stockItem.id,
			JSON.stringify( { shopId: input.shopId, familyId, dimension: input.dimension } ),
		],
	);

	return stockItem;
}

export async function updateStockItem(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: UpdateStockItemInput,
) {
	assertActorCan( actor, "manageCatalog", input.shopId );
	await lockStockItem( transaction, actor.organizationId, input.shopId, input.stockItemId );
	const current = await findStockItem(
		transaction,
		actor.organizationId,
		input.shopId,
		input.stockItemId,
	);
	const name = input.name === undefined ? current.name : normalizeRequiredText( input.name, "name" );
	const sku = input.sku === undefined ? current.sku : normalizeOptionalText( input.sku, 100 );
	const description =
		input.description === undefined
			? current.description
			: normalizeOptionalText( input.description, 2_000 );
	const preferredDisplayUnitCode =
		input.preferredDisplayUnitCode === undefined
			? current.preferred_display_unit_code
			: assertUnitDimension( input.preferredDisplayUnitCode, current.dimension ).code;
	const lowStockThreshold =
		input.lowStockThreshold === undefined
			? current.low_stock_threshold
			: normalizeThreshold( input.lowStockThreshold, current.dimension );
	const result = await transaction.query<StockItemRow>(
		`UPDATE stock_items
		 SET
			name = $4,
			sku = $5,
			description = $6,
			preferred_display_unit_code = $7,
			low_stock_threshold = $8,
			updated_at = now()
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3
		 RETURNING *`,
		[
			actor.organizationId,
			input.shopId,
			input.stockItemId,
			name,
			sku,
			description,
			preferredDisplayUnitCode,
			lowStockThreshold,
		],
	);

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'stock_item.updated', 'stock_item', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			input.stockItemId,
			JSON.stringify( { shopId: input.shopId } ),
		],
	);

	return result.rows[0];
}

export async function archiveStockItem(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	stockItemId: string,
	now = new Date(),
) {
	assertActorCan( actor, "archiveStockItem", shopId );
	await lockStockItem( transaction, actor.organizationId, shopId, stockItemId );
	await findStockItem( transaction, actor.organizationId, shopId, stockItemId );
	const result = await transaction.query<StockItemRow>(
		`UPDATE stock_items
		 SET archived_at = $4, updated_at = $4
		 WHERE organization_id = $1 AND shop_id = $2 AND id = $3
		 RETURNING *`,
		[actor.organizationId, shopId, stockItemId, now],
	);

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'stock_item.archived', 'stock_item', $3, $4::jsonb)`,
		[actor.organizationId, actor.userId, stockItemId, JSON.stringify( { shopId } )],
	);

	return result.rows[0];
}

export function listStockItems(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );

	return transaction.query<
		StockItemRow & {
			quantity: string;
			inventory_value: string | null;
			average_unit_cost: string | null;
			balance_version: string;
		}
	>(
		`SELECT
			si.*,
			COALESCE(ib.quantity, 0)::text AS quantity,
			ib.inventory_value::text AS inventory_value,
			ib.average_unit_cost::text AS average_unit_cost,
			COALESCE(ib.version, 0)::text AS balance_version
		 FROM stock_items si
		 LEFT JOIN inventory_balances ib ON ib.stock_item_id = si.id
		 WHERE si.organization_id = $1 AND si.shop_id = $2
		 ORDER BY lower(si.name), si.id`,
		[actor.organizationId, shopId],
	);
}

export async function getStockItemDetail(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	stockItemId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );
	const item = await findStockItem( transaction, actor.organizationId, shopId, stockItemId );
	const balance = await transaction.query<{
		quantity: string;
		inventory_value: string | null;
		average_unit_cost: string | null;
		version: string;
	}>(
		`SELECT quantity::text, inventory_value::text, average_unit_cost::text, version::text
		 FROM inventory_balances
		 WHERE organization_id = $1 AND shop_id = $2 AND stock_item_id = $3`,
		[actor.organizationId, shopId, stockItemId],
	);
	const movements = await transaction.query<{
		id: string;
		transaction_id: string;
		source_type: string;
		source_id: string;
		quantity_delta: string;
		inventory_value_delta: string | null;
		unit_cost_snapshot: string | null;
		effective_at: Date;
		created_at: Date;
	}>(
		`SELECT
			id,
			transaction_id,
			source_type,
			source_id,
			quantity_delta::text,
			inventory_value_delta::text,
			unit_cost_snapshot::text,
			effective_at,
			created_at
		 FROM inventory_movements
		 WHERE organization_id = $1 AND shop_id = $2 AND stock_item_id = $3
		 ORDER BY effective_at DESC, sequence DESC, id DESC`,
		[actor.organizationId, shopId, stockItemId],
	);

	return {
		item,
		balance: balance.rows[0] ?? {
			quantity: "0",
			inventory_value: "0",
			average_unit_cost: null,
			version: "0",
		},
		movements: movements.rows,
	};
}

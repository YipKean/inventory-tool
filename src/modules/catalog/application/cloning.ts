import { randomUUID } from "node:crypto";
import { normalizeCloneOpening, type CloneOpeningInput } from "@/modules/catalog/domain/cloning";
import type { InventoryDimension } from "@/modules/catalog/domain/units";
import { postInventory } from "@/modules/inventory/application/posting";
import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type CloneStockItemInput = Readonly<{
	sourceShopId: string;
	sourceStockItemId: string;
	destinationShopId: string;
	opening: CloneOpeningInput;
	openingCommand?: Readonly<{
		commandId: string;
		idempotencyKey: string;
		effectiveAt?: string;
	}>;
}>;

type CloneSourceRow = {
	id: string;
	shop_id: string;
	family_id: string;
	name: string;
	sku: string | null;
	description: string | null;
	dimension: InventoryDimension;
	base_unit_code: string;
	preferred_display_unit_code: string;
	low_stock_threshold: string | null;
	average_unit_cost: string | null;
};

export class CloneSourceError extends Error {
	readonly code = "clone_source_invalid";

	constructor( message: string ) {
		super( message );
		this.name = "CloneSourceError";
	}
}

export class DestinationFamilyExistsError extends Error {
	readonly code = "destination_family_exists";

	constructor( readonly existingStockItemId: string ) {
		super( "The destination already has a compatible family item; use that item instead." );
		this.name = "DestinationFamilyExistsError";
	}
}

function normalizeEffectiveAt( value: string | undefined ) {
	const timestamp = new Date( value ?? new Date().toISOString() );

	if ( Number.isNaN( timestamp.getTime() ) ) {
		throw new CloneSourceError( "The opening effective timestamp is invalid." );
	}

	return timestamp.toISOString();
}

export async function cloneStockItem(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: CloneStockItemInput,
) {
	assertActorCan( actor, "viewInventory", input.sourceShopId );
	assertActorCan( actor, "cloneStockItem", input.destinationShopId );

	if ( input.sourceShopId === input.destinationShopId ) {
		throw new CloneSourceError( "A clone requires a different destination shop." );
	}

	const sourceResult = await transaction.query<CloneSourceRow>(
		`SELECT
			si.id,
			si.shop_id,
			si.family_id,
			si.name,
			si.sku,
			si.description,
			si.dimension,
			si.base_unit_code,
			si.preferred_display_unit_code,
			si.low_stock_threshold::text,
			ib.average_unit_cost::text
		 FROM stock_items si
		 LEFT JOIN inventory_balances ib ON ib.stock_item_id = si.id
		 WHERE si.organization_id = $1
		 AND si.shop_id = $2
		 AND si.id = $3
		 AND si.archived_at IS NULL`,
		[actor.organizationId, input.sourceShopId, input.sourceStockItemId],
	);
	const source = sourceResult.rows[0];

	if ( !source ) {
		throw new CloneSourceError( "The source item is unavailable in the authoritative shop." );
	}

	const destination = await transaction.query<{ id: string }>(
		`SELECT id FROM shops
		 WHERE organization_id = $1 AND id = $2 AND archived_at IS NULL`,
		[actor.organizationId, input.destinationShopId],
	);

	if ( !destination.rows[0] ) {
		throw new CloneSourceError( "The destination shop is unavailable." );
	}

	const existing = await transaction.query<{ id: string }>(
		`SELECT id FROM stock_items
		 WHERE organization_id = $1 AND shop_id = $2 AND family_id = $3`,
		[actor.organizationId, input.destinationShopId, source.family_id],
	);

	if ( existing.rows[0] ) {
		throw new DestinationFamilyExistsError( existing.rows[0].id );
	}

	const opening = normalizeCloneOpening( input.opening, source.dimension );

	if ( opening.baseQuantity !== "0" && !input.openingCommand ) {
		throw new CloneSourceError( "A positive opening requires an idempotent posting command." );
	}

	const clonedResult = await transaction.query<{ id: string }>(
		`INSERT INTO stock_items (
				organization_id, shop_id, family_id, name, sku, description, dimension,
				base_unit_code, preferred_display_unit_code, low_stock_threshold, created_by_user_id
			 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
			 ON CONFLICT (shop_id, family_id) DO NOTHING
			 RETURNING id`,
		[
			actor.organizationId,
			input.destinationShopId,
			source.family_id,
			source.name,
			source.sku,
			source.description,
			source.dimension,
			source.base_unit_code,
			source.preferred_display_unit_code,
			source.low_stock_threshold,
			actor.userId,
		],
	);
	const cloned = clonedResult.rows[0];

	if ( !cloned ) {
		const concurrent = await transaction.query<{ id: string }>(
			`SELECT id FROM stock_items
			 WHERE organization_id = $1 AND shop_id = $2 AND family_id = $3`,
			[actor.organizationId, input.destinationShopId, source.family_id],
		);

		throw new DestinationFamilyExistsError( concurrent.rows[0]?.id ?? "unknown" );
	}

	const cloneId = randomUUID();
	const posting =
		opening.baseQuantity === "0"
			? null
			: await postInventory( transaction, actor, {
				commandId: input.openingCommand!.commandId,
				idempotencyKey: input.openingCommand!.idempotencyKey,
				shopId: input.destinationShopId,
				sourceType: "clone",
				sourceId: cloneId,
				effectiveAt: normalizeEffectiveAt( input.openingCommand!.effectiveAt ),
				lines: [
					{
						stockItemId: cloned.id,
						quantityDelta: opening.baseQuantity,
						inventoryValueDelta: opening.inventoryValue,
					},
				],
			} );

	await transaction.query(
		`INSERT INTO stock_item_clones (
			id, organization_id, source_shop_id, source_stock_item_id,
			destination_shop_id, destination_stock_item_id, family_id, dimension,
			suggested_average_unit_cost, opening_quantity, opening_unit_code,
			opening_base_quantity, opening_inventory_value, opening_unit_cost_snapshot,
			opening_cost_confirmed, inventory_transaction_id, created_by_user_id
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
		[
			cloneId,
			actor.organizationId,
			input.sourceShopId,
			source.id,
			input.destinationShopId,
			cloned.id,
			source.family_id,
			source.dimension,
			source.average_unit_cost,
			opening.quantity,
			opening.unitCode,
			opening.baseQuantity,
			opening.inventoryValue,
			opening.unitCostSnapshot,
			opening.costConfirmed,
			posting?.transactionId ?? null,
			actor.userId,
		],
	);
	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'stock_item.cloned', 'stock_item_clone', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			cloneId,
			JSON.stringify( {
				sourceShopId: input.sourceShopId,
				destinationShopId: input.destinationShopId,
				sourceStockItemId: source.id,
				destinationStockItemId: cloned.id,
			} ),
		],
	);

	return {
		cloneId,
		destinationStockItemId: cloned.id,
		suggestedAverageUnitCost: source.average_unit_cost,
		opening,
		posting,
	};
}

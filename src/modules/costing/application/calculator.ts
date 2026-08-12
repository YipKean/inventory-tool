import { calculateScratchCost, type CostLineInput } from "@/modules/costing/domain/calculator";
import type { InventoryDimension } from "@/modules/catalog/domain/units";
import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

type CostingItemRow = {
	stock_item_id: string;
	dimension: InventoryDimension;
	average_unit_cost: string | null;
};

export async function calculateScratchCostForShop(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
	lines: readonly CostLineInput[],
) {
	assertActorCan( actor, "viewInventory", shopId );
	assertActorCan( actor, "useCosting", shopId );
	const stockItemIds = [...new Set( lines.map( ( line ) => line.stockItemId ) )];

	if ( stockItemIds.length === 0 ) {
		return calculateScratchCost( lines, [] );
	}

	const items = await transaction.query<CostingItemRow>(
		`SELECT
			si.id AS stock_item_id,
			si.dimension,
			ib.average_unit_cost::text AS average_unit_cost
		 FROM stock_items si
		 LEFT JOIN inventory_balances ib
			ON ib.organization_id = si.organization_id
			AND ib.shop_id = si.shop_id
			AND ib.stock_item_id = si.id
		 WHERE si.organization_id = $1
		 AND si.shop_id = $2
		 AND si.id = ANY($3::uuid[])
		 AND si.archived_at IS NULL`,
		[actor.organizationId, shopId, stockItemIds],
	);

	return calculateScratchCost(
		lines,
		items.rows.map( ( item ) => ( {
			stockItemId: item.stock_item_id,
			dimension: item.dimension,
			averageUnitCost: item.average_unit_cost,
		} ) ),
	);
}

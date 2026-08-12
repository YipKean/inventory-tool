import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import type { StockStatus } from "@/modules/inventory/domain/stock-status";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export function listStockStatus(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );

	return transaction.query<{
		stock_item_id: string;
		name: string;
		low_stock_threshold: string | null;
		quantity: string;
		status: StockStatus;
	}>(
		`SELECT
			stock_item_id,
			name,
			low_stock_threshold::text,
			quantity::text,
			status
		 FROM stock_item_status
		 WHERE organization_id = $1 AND shop_id = $2
		 ORDER BY lower(name), stock_item_id`,
		[actor.organizationId, shopId],
	);
}

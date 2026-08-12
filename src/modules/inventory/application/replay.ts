import {
	assertActorCan,
	type ActorAuthorizationContext,
} from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type ReplayedInventoryBalance = Readonly<{
	stock_item_id: string;
	quantity: string;
	inventory_value: string | null;
	average_unit_cost: string | null;
	version: string;
}>;

export class BalanceProjectionMismatchError extends Error {
	readonly code = "balance_projection_mismatch";

	constructor() {
		super( "The inventory balance projection does not match immutable movement replay." );
		this.name = "BalanceProjectionMismatchError";
	}
}

export function readBalanceReplay(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );

	return transaction.query<ReplayedInventoryBalance>(
		`SELECT
			stock_item_id,
			quantity::text,
			inventory_value::text,
			average_unit_cost::text,
			version::text
		 FROM inventory_balance_replay
		 WHERE organization_id = $1 AND shop_id = $2
		 ORDER BY stock_item_id`,
		[actor.organizationId, shopId],
	);
}

export async function assertBalanceProjectionMatchesReplay(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	shopId: string,
) {
	assertActorCan( actor, "viewInventory", shopId );
	const mismatches = await transaction.query<{ stock_item_id: string }>(
		`SELECT balances.stock_item_id
		 FROM inventory_balances balances
		 JOIN inventory_balance_replay replay
			ON replay.organization_id = balances.organization_id
			AND replay.shop_id = balances.shop_id
			AND replay.stock_item_id = balances.stock_item_id
		 WHERE balances.organization_id = $1
		 AND balances.shop_id = $2
		 AND NOT (
			balances.quantity = replay.quantity
			AND balances.inventory_value IS NOT DISTINCT FROM replay.inventory_value
			AND balances.average_unit_cost IS NOT DISTINCT FROM replay.average_unit_cost
			AND balances.version = replay.version
		 )`,
		[actor.organizationId, shopId],
	);

	if ( mismatches.rows.length > 0 ) {
		throw new BalanceProjectionMismatchError();
	}
}

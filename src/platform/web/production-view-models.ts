import "server-only";
import type { InventoryDimension } from "@/modules/catalog/domain/units";
import { listStockItems } from "@/modules/catalog/application/catalog";
import {
	getProductionBatch,
	listProductionBatches,
	ProductionBatchNotFoundError,
} from "@/modules/production/application/batches";
import {
	AuthenticatedRequestError,
	runAuthenticatedShop,
} from "@/platform/auth/request-boundary";

export type ProductionRoute = "list" | "new" | "detail";

export type ProductionItemOption = Readonly<{
	id: string;
	name: string;
	dimension: InventoryDimension;
	unitCode: string;
	quantity: string;
	averageUnitCost: string | null;
}>;

export async function loadProductionRoute(
	route: ProductionRoute,
	shopId: string,
	productionBatchId?: string,
) {
	try {
		return await runAuthenticatedShop( shopId, async ( { actor, transaction } ) => {
			const visibleShops = await transaction.query<{ id: string; name: string }>(
				"SELECT id, name FROM shops WHERE organization_id = $1 AND archived_at IS NULL ORDER BY lower(name)",
				[actor.organizationId],
			);
			const catalog = await listStockItems( transaction, actor, shopId );
			const items: ProductionItemOption[] = catalog.rows
				.filter( ( item ) => !item.archived_at )
				.map( ( item ) => ( {
					id: item.id,
					name: item.name,
					dimension: item.dimension,
					unitCode: item.preferred_display_unit_code,
					quantity: item.quantity,
					averageUnitCost: item.average_unit_cost,
				} ) );
			const batches = route === "list" ? await listProductionBatches( transaction, actor, shopId ) : null;
			const detail =
				route === "detail" && productionBatchId
					? await getProductionBatch( transaction, actor, shopId, productionBatchId )
					: null;

			return {
				status: "ready" as const,
				organizationId: actor.organizationId,
				role: actor.role,
				shops: visibleShops.rows,
				items,
				batches: batches?.rows ?? [],
				detail,
			};
		} );
	} catch ( error ) {
		if ( error instanceof ProductionBatchNotFoundError ) {
			return { status: "not_found" as const };
		}

		if ( error instanceof AuthenticatedRequestError ) {
			const status: "provider_unconfigured" | "signed_out" | "no_access" =
				error.code === "provider_unconfigured" || error.code === "signed_out"
					? error.code
					: "no_access";

			return {
				status,
			};
		}

		throw error;
	}
}

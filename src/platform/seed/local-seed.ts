import { createStockItem } from "@/modules/catalog/application/catalog";
import { postInventory } from "@/modules/inventory/application/posting";
import { createShop } from "@/modules/shops/application/shops";
import type { ExternalPrincipal } from "@/platform/auth/contracts";
import type { ScopedDatabaseRuntime } from "@/platform/db/actor-transaction";

const seedShopName = "Foundation demo";
const seedItemName = "Creamer";

export type LocalSeedInput = Readonly<{
	organizationId: string;
	principal: ExternalPrincipal;
}>;

export async function seedLocalFoundation( database: ScopedDatabaseRuntime, input: LocalSeedInput ) {
	return database.runAsActor(
		{ principal: input.principal, organizationId: input.organizationId },
		async ( { actor, transaction } ) => {
			const existingShop = await transaction.query<{ id: string }>(
				`SELECT id FROM shops
				 WHERE organization_id = $1 AND lower(name) = lower($2) AND archived_at IS NULL
				 ORDER BY created_at LIMIT 1`,
				[actor.organizationId, seedShopName],
			);
			const shopId =
				existingShop.rows[0]?.id ?? ( await createShop( transaction, actor, seedShopName ) ).shopId;
			const existingItem = await transaction.query<{ id: string }>(
				`SELECT id FROM stock_items
				 WHERE organization_id = $1 AND shop_id = $2 AND lower(name) = lower($3)
				 AND archived_at IS NULL ORDER BY created_at LIMIT 1`,
				[actor.organizationId, shopId, seedItemName],
			);
			const stockItemId =
				existingItem.rows[0]?.id ??
				(
					await createStockItem( transaction, actor, {
						shopId,
						name: seedItemName,
						dimension: "mass",
						preferredDisplayUnitCode: "kg",
						lowStockThreshold: { quantity: "0.2", unitCode: "kg" },
					} )
				).id;
			const posting = await postInventory( transaction, actor, {
				commandId: "00000000-0000-4000-8000-000000000501",
				idempotencyKey: "local-foundation-seed-creamer-v1",
				shopId,
				sourceType: "seed",
				sourceId: "local-foundation-seed-v1",
				effectiveAt: "2026-01-01T00:00:00.000Z",
				lines: [{ stockItemId, quantityDelta: "1000", inventoryValueDelta: "6" }],
			} );

			return { shopId, stockItemId, transactionId: posting.transactionId };
		},
	);
}

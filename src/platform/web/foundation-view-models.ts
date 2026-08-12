import "server-only";
import { getStockItemDetail, listStockItems } from "@/modules/catalog/application/catalog";
import { listStockStatus } from "@/modules/inventory/application/stock-status";
import { getReceipt } from "@/modules/receiving/application/receipts";
import { getStocktake } from "@/modules/stocktakes/application/stocktakes";
import {
	AuthenticatedRequestError,
	resolveAuthenticatedRequest,
	runAuthenticatedActor,
	runAuthenticatedShop,
} from "@/platform/auth/request-boundary";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type OperationalRoute =
	| "overview"
	| "catalog"
	| "item"
	| "clone"
	| "movements"
	| "receiving"
	| "receiptNew"
	| "receiptDetail"
	| "stocktakes"
	| "stocktakeDetail"
	| "calculator";

export type OperationalRecord = Readonly<{
	id: string;
	primary: string;
	secondary: string;
	meta: string;
	href?: string;
	actionLabel?: string;
}>;

type ReadyOperationalViewModel = Readonly<{
	status: "ready";
	organizationId: string;
	role: string;
	records: readonly OperationalRecord[];
	shops: readonly Readonly<{ id: string; name: string }>[];
	options: readonly Readonly<{
		id: string;
		label: string;
		meta?: string;
		cost?: string | null;
	}>[];
}>;

export type OperationalViewModel =
	| Readonly<{ status: "provider_unconfigured" | "signed_out" | "no_access" }>
	| ReadyOperationalViewModel;

function text( value: unknown ) {
	if ( value === null || value === undefined ) return "—";
	if ( value instanceof Date ) return value.toISOString();
	return String( value );
}

function record(
	id: unknown,
	primary: unknown,
	secondary: unknown,
	meta: unknown,
	href?: string,
	actionLabel?: string,
): OperationalRecord {
	return {
		id: text( id ),
		primary: text( primary ),
		secondary: text( secondary ),
		meta: text( meta ),
		href,
		actionLabel,
	};
}

async function listMovements(
	transaction: ScopedTransaction,
	organizationId: string,
	shopId: string,
) {
	return transaction.query<{
		id: string;
		name: string;
		quantity_delta: string;
		source_type: string;
		created_at: Date;
	}>(
		`SELECT im.id, si.name, im.quantity_delta::text, im.source_type, im.created_at
		 FROM inventory_movements im
		 JOIN stock_items si ON si.id = im.stock_item_id
		 WHERE im.organization_id = $1 AND im.shop_id = $2
		 ORDER BY im.effective_at DESC, im.sequence DESC, im.id DESC`,
		[organizationId, shopId],
	);
}

async function loadReadyShopRoute(
	route: OperationalRoute,
	shopId: string,
	entityId: string | undefined,
) {
	return runAuthenticatedShop( shopId, async ( { actor, transaction } ) => {
		let records: OperationalRecord[] = [];
		let options: { id: string; label: string; meta?: string; cost?: string | null }[] = [];
		const visibleShops = await transaction.query<{ id: string; name: string }>(
			"SELECT id, name FROM shops WHERE organization_id = $1 AND archived_at IS NULL ORDER BY lower(name)",
			[actor.organizationId],
		);

		if ( route === "overview" ) {
			const result = await listStockStatus( transaction, actor, shopId );
			records = result.rows.map( ( row ) =>
				record(
					row.stock_item_id,
					row.name,
					row.quantity,
					row.status,
					`/shops/${shopId}/catalog/${row.stock_item_id}`,
					"viewItem",
				),
			);
		} else if ( route === "catalog" || route === "calculator" || route === "receiptNew" ) {
			const result = await listStockItems( transaction, actor, shopId );
			const active = result.rows.filter( ( row ) => !row.archived_at );
			records = active.map( ( row ) =>
				record(
					row.id,
					row.name,
					row.quantity,
					row.average_unit_cost ?? "Incomplete cost",
					route === "catalog" ? `/shops/${shopId}/catalog/${row.id}` : undefined,
					route === "catalog" ? "viewItem" : undefined,
				),
			);
			options = active.map( ( row ) => ( {
				id: row.id,
				label: row.name,
				meta: row.dimension,
				cost: row.average_unit_cost,
			} ) );
		} else if ( route === "item" || route === "clone" ) {
			if ( !entityId ) throw new AuthenticatedRequestError( "no_access" );
			const result = await getStockItemDetail( transaction, actor, shopId, entityId );
			records = [
				record(
					result.item.id,
					result.item.name,
					result.balance.quantity,
					result.balance.average_unit_cost ?? "Incomplete cost",
					route === "item" ? `/shops/${shopId}/catalog/${result.item.id}/clone` : undefined,
					route === "item" ? "cloneItem" : undefined,
				),
				...result.movements.map( ( movement ) =>
					record( movement.id, movement.source_type, movement.quantity_delta, movement.effective_at ),
				),
			];
			if ( route === "clone" ) {
				const destinations = await transaction.query<{ id: string; name: string }>(
					"SELECT id, name FROM shops WHERE organization_id = $1 AND id <> $2 AND archived_at IS NULL ORDER BY lower(name)",
					[actor.organizationId, shopId],
				);
				options = destinations.rows.map( ( shop ) => ( { id: shop.id, label: shop.name } ) );
			}
		} else if ( route === "movements" ) {
			const result = await listMovements( transaction, actor.organizationId, shopId );
			records = result.rows.map( ( row ) =>
				record(
					row.id,
					row.name,
					row.quantity_delta,
					`${row.source_type} · ${row.created_at.toISOString()}`,
				),
			);
		} else if ( route === "receiving" ) {
			const result = await transaction.query<{
				id: string;
				supplier: string | null;
				state: string;
				received_at: Date;
			}>(
				"SELECT id, supplier, state, received_at FROM stock_receipts WHERE organization_id = $1 AND shop_id = $2 ORDER BY received_at DESC, id DESC",
				[actor.organizationId, shopId],
			);
			records = result.rows.map( ( row ) =>
				record(
					row.id,
					row.supplier ?? "—",
					row.state,
					row.received_at,
					`/shops/${shopId}/receiving/${row.id}`,
					"viewReceipt",
				),
			);
		} else if ( route === "receiptDetail" ) {
			if ( !entityId ) throw new AuthenticatedRequestError( "no_access" );
			const result = await getReceipt( transaction, actor, shopId, entityId );
			records = [
				record(
					result.receipt.id,
					result.receipt.supplier ?? "—",
					result.receipt.state,
					result.receipt.received_at,
				),
				...result.lines.map( ( line, index ) =>
					record(
						`${result.receipt.id}-${index}`,
						( line as { stock_item_id?: unknown } ).stock_item_id,
						( line as { normalized_base_quantity?: unknown } ).normalized_base_quantity,
						( line as { total_value?: unknown } ).total_value,
					),
				),
			];
			const items = await listStockItems( transaction, actor, shopId );
			options = items.rows
				.filter( ( row ) => !row.archived_at )
				.map( ( row ) => ( { id: row.id, label: row.name, meta: row.dimension } ) );
		} else if ( route === "stocktakes" ) {
			const result = await transaction.query<{
				id: string;
				type: string;
				state: string;
				counted_at: Date;
			}>(
				"SELECT id, type, state, counted_at FROM stocktakes WHERE organization_id = $1 AND shop_id = $2 ORDER BY counted_at DESC, id DESC",
				[actor.organizationId, shopId],
			);
			records = result.rows.map( ( row ) =>
				record(
					row.id,
					row.type,
					row.state,
					row.counted_at,
					`/shops/${shopId}/stocktakes/${row.id}`,
					"viewStocktake",
				),
			);
			const items = await listStockItems( transaction, actor, shopId );
			options = items.rows
				.filter( ( row ) => !row.archived_at )
				.map( ( row ) => ( { id: row.id, label: row.name, meta: row.preferred_display_unit_code } ) );
		} else if ( route === "stocktakeDetail" ) {
			if ( !entityId ) throw new AuthenticatedRequestError( "no_access" );
			const result = await getStocktake( transaction, actor, shopId, entityId );
			records = [
				record(
					result.stocktake.id,
					result.stocktake.type,
					result.stocktake.state,
					result.stocktake.counted_at,
				),
				...result.lines.map( ( line ) =>
					record( line.id, line.stock_item_id, line.counted_quantity, line.variance ),
				),
			];
			options = result.lines.map( ( line ) => ( {
				id: line.stock_item_id,
				label: line.stock_item_id,
				meta: line.counted_unit_code,
			} ) );
		}

		return {
			status: "ready" as const,
			organizationId: actor.organizationId,
			role: actor.role,
			records,
			options,
			shops: visibleShops.rows,
		};
	} );
}

export async function loadOperationalRoute(
	route: OperationalRoute,
	shopId: string,
	entityId?: string,
): Promise<OperationalViewModel> {
	try {
		return await loadReadyShopRoute( route, shopId, entityId );
	} catch ( error ) {
		if ( error instanceof AuthenticatedRequestError ) {
			return {
				status:
					error.code === "provider_unconfigured" || error.code === "signed_out"
						? error.code
						: "no_access",
			};
		}

		throw error;
	}
}

export async function loadOrganizationRoute( kind: "shops" | "assignments" | "invitations" ) {
	const request = await resolveAuthenticatedRequest();

	if ( request.status !== "authenticated" ) return request;
	if ( request.admission.status !== "admitted" ) return { status: "no_access" as const };

	const records: OperationalRecord[] = [];
	const options: { id: string; label: string; meta?: string }[] = [];

	const membership = [...request.admission.memberships].sort( ( left, right ) =>
		left.organizationId.localeCompare( right.organizationId ),
	)[0]!;

	for ( const selectedMembership of [membership] ) {
		type OrganizationRecordRow = {
			id: string;
			name?: string;
			timezone?: string;
			email?: string;
			role?: string;
			shops?: string;
			invited_email?: string;
			expires_at?: Date;
		};
		const rows = await runAuthenticatedActor(
			selectedMembership.organizationId,
			( { actor, transaction } ) => {
				if ( kind === "shops" ) {
					return transaction.query<OrganizationRecordRow>(
						"SELECT id, name, timezone FROM shops WHERE organization_id = $1 AND archived_at IS NULL ORDER BY lower(name)",
						[actor.organizationId],
					);
				}
				if ( kind === "assignments" ) {
					return transaction.query<OrganizationRecordRow>(
						`SELECT m.id, u.email, m.role,
					 COALESCE(string_agg(s.name, ', ' ORDER BY s.name), '') AS shops
					 FROM memberships m JOIN app_users u ON u.id = m.user_id
					 LEFT JOIN shop_assignments sa ON sa.membership_id = m.id
					 LEFT JOIN shops s ON s.id = sa.shop_id
					 WHERE m.organization_id = $1 GROUP BY m.id, u.email, m.role ORDER BY u.email`,
						[actor.organizationId],
					);
				}
				return transaction.query<OrganizationRecordRow>(
					"SELECT id, invited_email, role, expires_at FROM invitations WHERE organization_id = $1 ORDER BY created_at DESC",
					[actor.organizationId],
				);
			},
		);
		const choiceRows =
			kind === "assignments" || kind === "invitations"
				? await runAuthenticatedActor(
					selectedMembership.organizationId,
					async ( { actor, transaction } ) => {
						const memberships = await transaction.query<{
								id: string;
								email: string;
								role: string;
							}>(
								`SELECT m.id, u.email, m.role FROM memberships m
					 JOIN app_users u ON u.id = m.user_id
					 WHERE m.organization_id = $1 AND m.role <> 'owner' ORDER BY u.email`,
								[actor.organizationId],
							);
						const shops = await transaction.query<{ id: string; name: string }>(
							"SELECT id, name FROM shops WHERE organization_id = $1 AND archived_at IS NULL ORDER BY lower(name)",
							[actor.organizationId],
						);
						return { memberships: memberships.rows, shops: shops.rows };
					},
				)
				: null;

		if ( choiceRows ) {
			options.push(
				...choiceRows.memberships.map( ( row ) => ( {
					id: row.id,
					label: `${row.email} · ${row.role}`,
					meta: "membership",
				} ) ),
				...choiceRows.shops.map( ( row ) => ( { id: row.id, label: row.name, meta: "shop" } ) ),
			);
		}

		for ( const row of rows.rows ) {
			const value: OrganizationRecordRow = row;
			records.push(
				record(
					value.id,
					value.name ?? value.email ?? value.invited_email,
					value.role ?? value.timezone,
					value.shops ?? value.expires_at ?? selectedMembership.organizationId,
					kind === "shops" ? `/shops/${value.id}` : undefined,
					kind === "shops" ? "openShop" : undefined,
				),
			);
		}
	}

	return {
		status: "ready" as const,
		organizationId: membership.organizationId,
		role: membership.role,
		records,
		options,
		shops: kind === "shops" ? records.map( ( entry ) => ( { id: entry.id, name: entry.primary } ) ) : [],
	};
}

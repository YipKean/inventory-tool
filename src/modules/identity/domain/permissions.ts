export type AppRole = "owner" | "manager" | "staff";

export type Permission =
	| "manageShops"
	| "manageUsers"
	| "manageCatalog"
	| "receiveStock"
	| "produceStock"
	| "cloneStockItem"
	| "archiveStockItem"
	| "enterStocktakeCount"
	| "finalizeStocktake"
	| "viewInventory"
	| "useCosting";

export type ActorAuthorizationContext = Readonly<{
	userId: string;
	membershipId: string;
	organizationId: string;
	role: AppRole;
	assignedShopIds: readonly string[];
}>;

const organizationPermissions = new Set<Permission>( ["manageShops", "manageUsers"] );
const shopPermissions = new Set<Permission>( [
	"manageCatalog",
	"receiveStock",
	"produceStock",
	"cloneStockItem",
	"archiveStockItem",
	"enterStocktakeCount",
	"finalizeStocktake",
	"viewInventory",
	"useCosting",
] );

export const rolePermissions: Readonly<Record<AppRole, ReadonlySet<Permission>>> = {
	owner: new Set( [...organizationPermissions, ...shopPermissions] ),
	manager: new Set( [
		"manageCatalog",
		"receiveStock",
		"produceStock",
		"cloneStockItem",
		"archiveStockItem",
		"enterStocktakeCount",
		"finalizeStocktake",
		"viewInventory",
		"useCosting",
	] ),
	staff: new Set( [
		"receiveStock",
		"produceStock",
		"enterStocktakeCount",
		"viewInventory",
		"useCosting",
	] ),
};

export function actorCan(
	actor: ActorAuthorizationContext,
	permission: Permission,
	shopId?: string,
) {
	if ( !rolePermissions[actor.role].has( permission ) ) {
		return false;
	}

	if ( organizationPermissions.has( permission ) ) {
		return actor.role === "owner";
	}

	if ( !shopId ) {
		return false;
	}

	if ( actor.role === "owner" ) {
		return true;
	}

	return actor.assignedShopIds.includes( shopId );
}

export class PermissionDeniedError extends Error {
	readonly code = "permission_denied";

	constructor() {
		super( "The actor does not have permission for this operation." );
		this.name = "PermissionDeniedError";
	}
}

export function assertActorCan(
	actor: ActorAuthorizationContext,
	permission: Permission,
	shopId?: string,
) {
	if ( !actorCan( actor, permission, shopId ) ) {
		throw new PermissionDeniedError();
	}
}

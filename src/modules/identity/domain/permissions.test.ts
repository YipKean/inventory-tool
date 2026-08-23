import { describe, expect, it } from "vitest";
import { actorCan, type ActorAuthorizationContext, type AppRole } from "./permissions";

const assignedShopId = "00000000-0000-4000-8000-000000000001";
const otherShopId = "00000000-0000-4000-8000-000000000002";

function actor( role: AppRole ): ActorAuthorizationContext {
	return {
		userId: "user",
		membershipId: "membership",
		organizationId: "organization",
		role,
		assignedShopIds: [assignedShopId],
	};
}

describe( "role permissions", () => {
	it( "allows owners to manage the organization and every shop", () => {
		expect( actorCan( actor( "owner" ), "manageUsers" ) ).toBe( true );
		expect( actorCan( actor( "owner" ), "manageCatalog", otherShopId ) ).toBe( true );
		expect( actorCan( actor( "owner" ), "produceStock", otherShopId ) ).toBe( true );
	} );

	it( "limits managers to assigned-shop operational management", () => {
		expect( actorCan( actor( "manager" ), "manageUsers" ) ).toBe( false );
		expect( actorCan( actor( "manager" ), "finalizeStocktake", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "manager" ), "produceStock", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "manager" ), "finalizeStocktake", otherShopId ) ).toBe( false );
	} );

	it( "limits staff to assigned-shop daily work", () => {
		expect( actorCan( actor( "staff" ), "receiveStock", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "staff" ), "produceStock", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "staff" ), "produceStock", otherShopId ) ).toBe( false );
		expect( actorCan( actor( "staff" ), "enterStocktakeCount", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "staff" ), "viewInventory", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "staff" ), "useCosting", assignedShopId ) ).toBe( true );
		expect( actorCan( actor( "staff" ), "manageCatalog", assignedShopId ) ).toBe( false );
		expect( actorCan( actor( "staff" ), "finalizeStocktake", assignedShopId ) ).toBe( false );
	} );

	it( "requires explicit shop context for every shop-scoped permission", () => {
		expect( actorCan( actor( "owner" ), "viewInventory" ) ).toBe( false );
		expect( actorCan( actor( "manager" ), "viewInventory" ) ).toBe( false );
	} );
} );

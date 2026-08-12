import {
	assertActorCan,
	type ActorAuthorizationContext,
	type AppRole,
} from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export async function createShop(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	name: string,
) {
	assertActorCan( actor, "manageShops" );

	const normalizedName = name.trim();

	if ( !normalizedName ) {
		throw new Error( "A shop name is required." );
	}

	type ShopRow = { id: string };
	const result = await transaction.query<ShopRow>(
		`INSERT INTO shops (organization_id, name)
		 VALUES ($1, $2)
		 RETURNING id`,
		[actor.organizationId, normalizedName],
	);
	const shopId = result.rows[0]?.id;

	if ( !shopId ) {
		throw new Error( "The shop could not be created." );
	}

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'shop.created', 'shop', $3, $4::jsonb)`,
		[actor.organizationId, actor.userId, shopId, JSON.stringify( { name: normalizedName } )],
	);

	return { shopId };
}

export async function assignMembershipToShops(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	membershipId: string,
	shopIds: readonly string[],
) {
	assertActorCan( actor, "manageUsers" );

	type MembershipRow = { role: AppRole };
	const membershipResult = await transaction.query<MembershipRow>(
		`SELECT role FROM memberships
		 WHERE id = $1 AND organization_id = $2`,
		[membershipId, actor.organizationId],
	);
	const membership = membershipResult.rows[0];

	if ( !membership ) {
		throw new Error( "The membership does not belong to this organization." );
	}

	if ( membership.role === "owner" ) {
		throw new Error( "Owners reach every organization shop and cannot have shop assignments." );
	}

	const normalizedShopIds = [...new Set( shopIds )].sort();
	await transaction.query(
		"DELETE FROM shop_assignments WHERE organization_id = $1 AND membership_id = $2",
		[actor.organizationId, membershipId],
	);

	for ( const shopId of normalizedShopIds ) {
		await transaction.query(
			`INSERT INTO shop_assignments (organization_id, membership_id, shop_id)
			 VALUES ($1, $2, $3)`,
			[actor.organizationId, membershipId, shopId],
		);
	}

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'membership.assignments_updated', 'membership', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			membershipId,
			JSON.stringify( { shopIds: normalizedShopIds } ),
		],
	);
}

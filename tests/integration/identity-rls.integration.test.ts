import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acceptInvitation } from "@/modules/identity/application/invitations";
import { createInvitationToken, InvitationError } from "@/modules/identity/domain/invitation";
import { ApplicationAccessDeniedError } from "@/platform/db/actor-transaction";
import { createLocalDatabase } from "@/platform/db/local";

type Seed = {
	organizationOneId: string;
	organizationTwoId: string;
	shopOneId: string;
	shopTwoId: string;
	shopOtherOrganizationId: string;
	owner: { subject: string; email: string };
	ownerTwo: { subject: string; email: string };
	manager: { subject: string; email: string };
	staff: { subject: string; email: string };
	managerUserId: string;
	managerMembershipId: string;
	mutableMembershipId: string;
};

const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;
const runtimeDatabaseUrl = process.env.RUNTIME_DATABASE_URL;

if ( !migrationDatabaseUrl || !runtimeDatabaseUrl ) {
	throw new Error( "MIGRATION_DATABASE_URL and RUNTIME_DATABASE_URL are required." );
}

const migrationPool = new Pool( { connectionString: migrationDatabaseUrl, max: 2 } );
const runtimeDatabase = createLocalDatabase( runtimeDatabaseUrl );
const singleConnectionRuntime = createLocalDatabase( runtimeDatabaseUrl, { maxConnections: 1 } );
const directRuntimePool = new Pool( { connectionString: runtimeDatabaseUrl, max: 2 } );
let seed: Seed;

async function insertUser( subject: string, email: string ) {
	const result = await migrationPool.query<{ id: string }>(
		"INSERT INTO app_users (external_subject, email) VALUES ($1, $2) RETURNING id",
		[subject, email],
	);

	return result.rows[0].id;
}

async function insertMembership( organizationId: string, userId: string, role: string ) {
	const result = await migrationPool.query<{ id: string }>(
		"INSERT INTO memberships (organization_id, user_id, role) VALUES ($1, $2, $3) RETURNING id",
		[organizationId, userId, role],
	);

	return result.rows[0].id;
}

async function insertInvitation(
	invitedEmail: string,
	expiresAt: Date,
	shopId?: string,
	createdAt = new Date(),
) {
	const { rawToken, tokenHash } = createInvitationToken();
	const result = await migrationPool.query<{ id: string }>(
		`INSERT INTO invitations (
			organization_id, invited_email, role, token_hash, expires_at, created_at
		 ) VALUES ($1, $2, 'staff', $3, $4, $5)
		 RETURNING id`,
		[seed.organizationOneId, invitedEmail, tokenHash, expiresAt, createdAt],
	);
	const invitationId = result.rows[0].id;

	if ( shopId ) {
		await migrationPool.query(
			`INSERT INTO invitation_shop_assignments (organization_id, invitation_id, shop_id)
			 VALUES ($1, $2, $3)`,
			[seed.organizationOneId, invitationId, shopId],
		);
	}

	return { invitationId, rawToken, tokenHash };
}

async function readFailedAcceptanceState( invitationId: string, externalSubject: string ) {
	const result = await migrationPool.query<{
		accepted_at: Date | null;
		accepted_by_user_id: string | null;
		user_exists: boolean;
		membership_exists: boolean;
		assignment_exists: boolean;
		audit_exists: boolean;
	}>(
		`SELECT
			i.accepted_at,
			i.accepted_by_user_id,
			EXISTS (
				SELECT 1 FROM app_users u WHERE u.external_subject = $2
			) AS user_exists,
			EXISTS (
				SELECT 1
				FROM memberships m
				JOIN app_users u ON u.id = m.user_id
				WHERE u.external_subject = $2
			) AS membership_exists,
			EXISTS (
				SELECT 1
				FROM shop_assignments sa
				JOIN memberships m ON m.id = sa.membership_id
				JOIN app_users u ON u.id = m.user_id
				WHERE u.external_subject = $2
			) AS assignment_exists,
			EXISTS (
				SELECT 1
				FROM audit_events ae
				WHERE ae.event_type = 'invitation.accepted'
				AND ae.entity_id = $1
			) AS audit_exists
		 FROM invitations i
		 WHERE i.id = $1`,
		[invitationId, externalSubject],
	);

	return result.rows[0];
}

async function expectActorSqlDenied(
	principal: Seed["owner"] | Seed["manager"] | Seed["staff"],
	organizationId: string,
	sql: string,
	parameters: readonly unknown[],
) {
	await expect(
		runtimeDatabase.runAsActor( { principal, organizationId }, ( { transaction } ) =>
			transaction.query( sql, parameters ),
		),
	).rejects.toMatchObject( { code: "42501" } );
}

beforeAll( async () => {
	const suffix = randomUUID();
	const organizations = await migrationPool.query<{ id: string }>(
		"INSERT INTO organizations (name) VALUES ($1), ($2) RETURNING id",
		[`RLS One ${suffix}`, `RLS Two ${suffix}`],
	);
	const [organizationOneId, organizationTwoId] = organizations.rows.map( ( row ) => row.id );
	const shops = await migrationPool.query<{ id: string; organization_id: string }>(
		`INSERT INTO shops (organization_id, name)
		 VALUES ($1, 'One A'), ($1, 'One B'), ($2, 'Two A')
		 RETURNING id, organization_id`,
		[organizationOneId, organizationTwoId],
	);
	const organizationOneShops = shops.rows.filter(
		( shop ) => shop.organization_id === organizationOneId,
	);
	const organizationTwoShop = shops.rows.find( ( shop ) => shop.organization_id === organizationTwoId );

	if ( !organizationOneId || !organizationTwoId || !organizationTwoShop ) {
		throw new Error( "The integration fixture could not create organizations and shops." );
	}

	const owner = { subject: `owner-${suffix}`, email: `owner-${suffix}@example.com` };
	const ownerTwo = { subject: `owner-two-${suffix}`, email: `owner-two-${suffix}@example.com` };
	const manager = { subject: `manager-${suffix}`, email: `manager-${suffix}@example.com` };
	const staff = { subject: `staff-${suffix}`, email: `staff-${suffix}@example.com` };
	const mutable = { subject: `mutable-${suffix}`, email: `mutable-${suffix}@example.com` };
	const ownerUserId = await insertUser( owner.subject, owner.email );
	const ownerTwoUserId = await insertUser( ownerTwo.subject, ownerTwo.email );
	const managerUserId = await insertUser( manager.subject, manager.email );
	const staffUserId = await insertUser( staff.subject, staff.email );
	const mutableUserId = await insertUser( mutable.subject, mutable.email );
	await insertMembership( organizationOneId, ownerUserId, "owner" );
	await insertMembership( organizationTwoId, ownerTwoUserId, "owner" );
	const managerMembershipId = await insertMembership( organizationOneId, managerUserId, "manager" );
	const staffMembershipId = await insertMembership( organizationOneId, staffUserId, "staff" );
	const mutableMembershipId = await insertMembership( organizationOneId, mutableUserId, "staff" );
	await migrationPool.query(
		`INSERT INTO shop_assignments (organization_id, membership_id, shop_id)
		 VALUES ($1, $2, $3), ($1, $4, $5)`,
		[
			organizationOneId,
			managerMembershipId,
			organizationOneShops[0].id,
			staffMembershipId,
			organizationOneShops[1].id,
		],
	);
	await migrationPool.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id
		 ) VALUES ($1, $2, 'fixture.created', 'organization', $1)`,
		[organizationOneId, ownerUserId],
	);

	seed = {
		organizationOneId,
		organizationTwoId,
		shopOneId: organizationOneShops[0].id,
		shopTwoId: organizationOneShops[1].id,
		shopOtherOrganizationId: organizationTwoShop.id,
		owner,
		ownerTwo,
		manager,
		staff,
		managerUserId,
		managerMembershipId,
		mutableMembershipId,
	};
} );

afterAll( async () => {
	await runtimeDatabase.close();
	await singleConnectionRuntime.close();
	await directRuntimePool.end();
	await migrationPool.end();
} );

describe( "runtime-role RLS", () => {
	it( "keeps the runtime role non-superuser, non-bypass, and noinherit", async () => {
		const role = await migrationPool.query<{
			rolsuper: boolean;
			rolbypassrls: boolean;
			rolinherit: boolean;
		}>(
			"SELECT rolsuper, rolbypassrls, rolinherit FROM pg_roles WHERE rolname = 'stock_tooling_runtime'",
		);

		expect( role.rows[0] ).toEqual( {
			rolsuper: false,
			rolbypassrls: false,
			rolinherit: false,
		} );

		const protectedTables = await migrationPool.query<{
			relname: string;
			relrowsecurity: boolean;
			relforcerowsecurity: boolean;
			owner: string;
		}>(
			`SELECT
				relname,
				relrowsecurity,
				relforcerowsecurity,
				pg_get_userbyid(relowner) AS owner
			 FROM pg_class
			 WHERE relnamespace = 'public'::regnamespace
			 AND relname = ANY($1::text[])
			 ORDER BY relname`,
			[
				[
					"app_users",
					"audit_events",
					"invitation_shop_assignments",
					"invitations",
					"memberships",
					"organizations",
					"shop_assignments",
					"shops",
				],
			],
		);

		expect( protectedTables.rows ).toHaveLength( 8 );
		expect(
			protectedTables.rows.every(
				( table ) =>
					table.relrowsecurity &&
					table.relforcerowsecurity &&
					table.owner === "stock_tooling_migrator",
			),
		).toBe( true );
	} );

	it( "grants runtime updates only on approved mutable columns", async () => {
		const gateTwoTables = ["app_users", "invitations", "memberships", "organizations", "shops"];
		const tableUpdates = await migrationPool.query<{ table_name: string }>(
			`SELECT table_name
			 FROM information_schema.table_privileges
			 WHERE grantee = 'stock_tooling_runtime'
			 AND table_schema = 'public'
			 AND table_name = ANY($1::text[])
			 AND privilege_type = 'UPDATE'`,
			[gateTwoTables],
		);
		const columnUpdates = await migrationPool.query<{
			table_name: string;
			column_name: string;
		}>(
			`SELECT table_name, column_name
			 FROM information_schema.column_privileges
			 WHERE grantee = 'stock_tooling_runtime'
			 AND table_schema = 'public'
			 AND table_name = ANY($1::text[])
			 AND privilege_type = 'UPDATE'
			 ORDER BY table_name, column_name`,
			[gateTwoTables],
		);

		expect( tableUpdates.rows ).toEqual( [] );
		expect( columnUpdates.rows ).toEqual( [
			{ table_name: "app_users", column_name: "email" },
			{ table_name: "app_users", column_name: "updated_at" },
			{ table_name: "invitations", column_name: "accepted_at" },
			{ table_name: "invitations", column_name: "accepted_by_user_id" },
			{ table_name: "memberships", column_name: "role" },
			{ table_name: "memberships", column_name: "updated_at" },
			{ table_name: "organizations", column_name: "name" },
			{ table_name: "organizations", column_name: "updated_at" },
			{ table_name: "shops", column_name: "archived_at" },
			{ table_name: "shops", column_name: "name" },
			{ table_name: "shops", column_name: "time_zone" },
			{ table_name: "shops", column_name: "updated_at" },
		] );
	} );

	it( "lets an owner reach every shop in the organization", async () => {
		const result = await runtimeDatabase.runAsActor(
			{ principal: seed.owner, organizationId: seed.organizationOneId },
			async ( { actor, transaction } ) => {
				const shops = await transaction.query<{ id: string }>(
					"SELECT id FROM actor_accessible_shops ORDER BY id",
				);

				return { actor, shopIds: shops.rows.map( ( shop ) => shop.id ) };
			},
		);

		expect( result.actor.role ).toBe( "owner" );
		expect( result.shopIds ).toEqual( expect.arrayContaining( [seed.shopOneId, seed.shopTwoId] ) );
		expect( result.shopIds ).not.toContain( seed.shopOtherOrganizationId );
	} );

	it( "limits managers and staff to their assigned shops", async () => {
		const readShopIds = ( principal: Seed["manager"] | Seed["staff"] ) =>
			runtimeDatabase.runAsActor(
				{ principal, organizationId: seed.organizationOneId },
				async ( { transaction } ) => {
					const result = await transaction.query<{ id: string }>(
						"SELECT id FROM actor_accessible_shops ORDER BY id",
					);

					return result.rows.map( ( row ) => row.id );
				},
			);

		const [managerShops, staffShops] = await Promise.all( [
			readShopIds( seed.manager ),
			readShopIds( seed.staff ),
		] );

		expect( managerShops ).toEqual( [seed.shopOneId] );
		expect( staffShops ).toEqual( [seed.shopTwoId] );
	} );

	it( "isolates organization, role, and shop context for overlapping actors", async () => {
		let arrivals = 0;
		let releaseTransactions: () => void = () => undefined;
		let reportBothArrived: () => void = () => undefined;
		const bothArrived = new Promise<void>( ( resolve ) => {
			reportBothArrived = resolve;
		} );
		const released = new Promise<void>( ( resolve ) => {
			releaseTransactions = resolve;
		} );
		const readContext = ( principal: Seed["manager"] | Seed["ownerTwo"], organizationId: string ) =>
			runtimeDatabase.runAsActor( { principal, organizationId }, async ( { transaction } ) => {
				arrivals += 1;
				if ( arrivals === 2 ) {
					reportBothArrived();
				}

				await released;
				const result = await transaction.query<{
					organization_id: string;
					role: string;
					shop_ids: string;
				}>(
					`SELECT
						current_setting('app.actor_organization_id') AS organization_id,
						current_setting('app.actor_role') AS role,
						current_setting('app.actor_shop_ids') AS shop_ids`,
				);

				return result.rows[0];
			} );
		const managerContext = readContext( seed.manager, seed.organizationOneId );
		const otherOwnerContext = readContext( seed.ownerTwo, seed.organizationTwoId );

		await bothArrived;
		releaseTransactions();
		const [manager, otherOwner] = await Promise.all( [managerContext, otherOwnerContext] );

		expect( manager ).toEqual( {
			organization_id: seed.organizationOneId,
			role: "manager",
			shop_ids: `{${seed.shopOneId}}`,
		} );
		expect( otherOwner ).toEqual( {
			organization_id: seed.organizationTwoId,
			role: "owner",
			shop_ids: "{}",
		} );
	} );

	it( "denies unaffiliated and cross-organization identities", async () => {
		await expect(
			runtimeDatabase.runAsActor(
				{
					principal: { subject: `unaffiliated-${randomUUID()}`, email: "none@example.com" },
					organizationId: seed.organizationOneId,
				},
				async () => undefined,
			),
		).rejects.toBeInstanceOf( ApplicationAccessDeniedError );

		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.owner, organizationId: seed.organizationTwoId },
				async () => undefined,
			),
		).rejects.toBeInstanceOf( ApplicationAccessDeniedError );
	} );

	it( "protects tables, invoker views, and actor helper functions", async () => {
		const managerResult = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			async ( { transaction } ) => {
				const audit = await transaction.query( "SELECT id FROM audit_events" );
				const organizations = await transaction.query<{ id: string }>(
					"SELECT id FROM organizations",
				);
				const helper = await transaction.query<{ assigned: boolean; other: boolean }>(
					`SELECT
						app_actor_has_shop($1, $2) AS assigned,
						app_actor_has_shop($1, $3) AS other`,
					[seed.organizationOneId, seed.shopOneId, seed.shopTwoId],
				);

				return { audit, organizations, helper: helper.rows[0] };
			},
		);

		expect( managerResult.audit.rows ).toEqual( [] );
		expect( managerResult.organizations.rows ).toEqual( [{ id: seed.organizationOneId }] );
		expect( managerResult.helper ).toEqual( { assigned: true, other: false } );
	} );

	it( "denies an unscoped runtime connection across tables, views, and helpers", async () => {
		const client = await directRuntimePool.connect();

		try {
			const tables = await client.query<{
				organizations: number;
				users: number;
				memberships: number;
				shops: number;
				assignments: number;
				invitations: number;
				invitation_assignments: number;
				audits: number;
			}>(
				`SELECT
					(SELECT count(*)::int FROM organizations) AS organizations,
					(SELECT count(*)::int FROM app_users) AS users,
					(SELECT count(*)::int FROM memberships) AS memberships,
					(SELECT count(*)::int FROM shops) AS shops,
					(SELECT count(*)::int FROM shop_assignments) AS assignments,
					(SELECT count(*)::int FROM invitations) AS invitations,
					(SELECT count(*)::int FROM invitation_shop_assignments) AS invitation_assignments,
					(SELECT count(*)::int FROM audit_events) AS audits`,
			);
			const view = await client.query( "SELECT id FROM actor_accessible_shops" );
			const helpers = await client.query<{
				organization_id: string | null;
				is_owner: boolean | null;
				has_shop: boolean | null;
			}>(
				`SELECT
					app_current_actor_organization_id() AS organization_id,
					app_actor_is_owner($1) AS is_owner,
					app_actor_has_shop($1, $2) AS has_shop`,
				[seed.organizationOneId, seed.shopOneId],
			);

			expect( tables.rows[0] ).toEqual( {
				organizations: 0,
				users: 0,
				memberships: 0,
				shops: 0,
				assignments: 0,
				invitations: 0,
				invitation_assignments: 0,
				audits: 0,
			} );
			expect( view.rows ).toEqual( [] );
			expect( helpers.rows[0] ).toEqual( {
				organization_id: null,
				is_owner: null,
				has_shop: null,
			} );
			await expect(
				client.query( "INSERT INTO organizations (name) VALUES ('forbidden')" ),
			).rejects.toMatchObject( { code: "42501" } );
			await expect(
				client.query( "UPDATE app_users SET external_subject = 'forbidden'" ),
			).rejects.toMatchObject( { code: "42501" } );
			await expect(
				client.query(
					"INSERT INTO actor_accessible_shops (organization_id, name) VALUES ($1, 'forbidden')",
					[seed.organizationOneId],
				),
			).rejects.toMatchObject( { code: "42501" } );
		} finally {
			client.release();
		}
	} );

	it( "allows approved owner administration and denies manager and staff administration", async () => {
		const organizationName = `Owner organization ${randomUUID()}`;
		const shopName = `Owner shop ${randomUUID()}`;
		const { tokenHash } = createInvitationToken();
		const invitedEmail = `owner-created-${randomUUID()}@example.com`;

		await runtimeDatabase.runAsActor(
			{ principal: seed.owner, organizationId: seed.organizationOneId },
			async ( { transaction } ) => {
				const organization = await transaction.query(
					"UPDATE organizations SET name = $2, updated_at = now() WHERE id = $1",
					[seed.organizationOneId, organizationName],
				);
				const shop = await transaction.query(
					`UPDATE shops
					 SET name = $2, time_zone = 'Australia/Perth', archived_at = NULL, updated_at = now()
					 WHERE id = $1`,
					[seed.shopOneId, shopName],
				);
				const membership = await transaction.query(
					"UPDATE memberships SET role = 'manager', updated_at = now() WHERE id = $1",
					[seed.mutableMembershipId],
				);
				const invitation = await transaction.query(
					`INSERT INTO invitations (
						organization_id, invited_email, role, token_hash, expires_at, created_by_user_id
					 ) VALUES ($1, $2, 'staff', $3, now() + interval '7 days', app_current_actor_user_id())`,
					[seed.organizationOneId, invitedEmail, tokenHash],
				);

				expect( organization.rowCount ).toBe( 1 );
				expect( shop.rowCount ).toBe( 1 );
				expect( membership.rowCount ).toBe( 1 );
				expect( invitation.rowCount ).toBe( 1 );
			},
		);

		const managerOrganizationUpdate = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { transaction } ) =>
				transaction.query( "UPDATE organizations SET name = 'forbidden' WHERE id = $1", [
					seed.organizationOneId,
				] ),
		);
		const managerRoleUpdate = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { transaction } ) =>
				transaction.query( "UPDATE memberships SET role = 'owner' WHERE id = $1", [
					seed.managerMembershipId,
				] ),
		);
		const staffShopUpdate = await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { transaction } ) =>
				transaction.query( "UPDATE shops SET name = 'forbidden' WHERE id = $1", [seed.shopTwoId] ),
		);

		expect( managerOrganizationUpdate.rowCount ).toBe( 0 );
		expect( managerRoleUpdate.rowCount ).toBe( 0 );
		expect( staffShopUpdate.rowCount ).toBe( 0 );
		await expectActorSqlDenied(
			seed.manager,
			seed.organizationOneId,
			`INSERT INTO invitations (organization_id, invited_email, role, token_hash, expires_at)
			 VALUES ($1, $2, 'staff', $3, now() + interval '7 days')`,
			[
				seed.organizationOneId,
				`manager-${randomUUID()}@example.com`,
				createInvitationToken().tokenHash,
			],
		);

		const persisted = await migrationPool.query<{
			organization_name: string;
			shop_name: string;
			mutable_role: string;
			invitation_exists: boolean;
		}>(
			`SELECT
				(SELECT name FROM organizations WHERE id = $1) AS organization_name,
				(SELECT name FROM shops WHERE id = $2) AS shop_name,
				(SELECT role::text FROM memberships WHERE id = $3) AS mutable_role,
				EXISTS (SELECT 1 FROM invitations WHERE token_hash = $4) AS invitation_exists`,
			[seed.organizationOneId, seed.shopOneId, seed.mutableMembershipId, tokenHash],
		);
		expect( persisted.rows[0] ).toEqual( {
			organization_name: organizationName,
			shop_name: shopName,
			mutable_role: "manager",
			invitation_exists: true,
		} );
	} );

	it( "rejects runtime changes to identity and tenant linkage columns", async () => {
		const invitation = await insertInvitation(
			`immutable-${randomUUID()}@example.com`,
			new Date( Date.now() + 60_000 ),
		);
		const replacementTokenHash = createInvitationToken().tokenHash;
		const replacementId = randomUUID();

		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE organizations SET id = $2 WHERE id = $1",
			[seed.organizationOneId, replacementId],
		);
		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE shops SET organization_id = $2 WHERE id = $1",
			[seed.shopOneId, seed.organizationTwoId],
		);
		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE memberships SET organization_id = $2 WHERE id = $1",
			[seed.managerMembershipId, seed.organizationTwoId],
		);
		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE memberships SET user_id = $2 WHERE id = $1",
			[seed.managerMembershipId, randomUUID()],
		);
		await expectActorSqlDenied(
			seed.manager,
			seed.organizationOneId,
			"UPDATE app_users SET external_subject = $2 WHERE id = $1",
			[seed.managerUserId, `relinked-${randomUUID()}`],
		);
		const ownerGlobalUserUpdate = await runtimeDatabase.runAsActor(
			{ principal: seed.owner, organizationId: seed.organizationOneId },
			( { transaction } ) =>
				transaction.query( "UPDATE app_users SET email = $2 WHERE id = $1", [
					seed.managerUserId,
					`hijacked-${randomUUID()}@example.com`,
				] ),
		);
		expect( ownerGlobalUserUpdate.rowCount ).toBe( 0 );
		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE invitations SET organization_id = $2 WHERE id = $1",
			[invitation.invitationId, seed.organizationTwoId],
		);
		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE invitations SET role = 'owner' WHERE id = $1",
			[invitation.invitationId],
		);
		await expectActorSqlDenied(
			seed.owner,
			seed.organizationOneId,
			"UPDATE invitations SET token_hash = $2 WHERE id = $1",
			[invitation.invitationId, replacementTokenHash],
		);
		const ownerInvitationConsumption = await runtimeDatabase.runAsActor(
			{ principal: seed.owner, organizationId: seed.organizationOneId },
			( { transaction } ) =>
				transaction.query(
					`UPDATE invitations
					 SET accepted_at = now(), accepted_by_user_id = app_current_actor_user_id()
					 WHERE id = $1`,
					[invitation.invitationId],
				),
		);
		expect( ownerInvitationConsumption.rowCount ).toBe( 0 );

		const state = await migrationPool.query<{
			organization_exists: boolean;
			shop_organization_id: string;
			membership_organization_id: string;
			membership_user_id: string;
			external_subject: string;
			email: string;
			invitation_organization_id: string;
			invitation_role: string;
			invitation_token_hash: string;
			invitation_accepted_at: Date | null;
		}>(
			`SELECT
				EXISTS (SELECT 1 FROM organizations WHERE id = $1) AS organization_exists,
				(SELECT organization_id FROM shops WHERE id = $2) AS shop_organization_id,
				(SELECT organization_id FROM memberships WHERE id = $3) AS membership_organization_id,
				(SELECT user_id FROM memberships WHERE id = $3) AS membership_user_id,
				(SELECT external_subject FROM app_users WHERE id = $4) AS external_subject,
				(SELECT email FROM app_users WHERE id = $4) AS email,
				(SELECT organization_id FROM invitations WHERE id = $5) AS invitation_organization_id,
				(SELECT role::text FROM invitations WHERE id = $5) AS invitation_role,
				(SELECT token_hash FROM invitations WHERE id = $5) AS invitation_token_hash,
				(SELECT accepted_at FROM invitations WHERE id = $5) AS invitation_accepted_at`,
			[
				seed.organizationOneId,
				seed.shopOneId,
				seed.managerMembershipId,
				seed.managerUserId,
				invitation.invitationId,
			],
		);
		expect( state.rows[0] ).toEqual( {
			organization_exists: true,
			shop_organization_id: seed.organizationOneId,
			membership_organization_id: seed.organizationOneId,
			membership_user_id: seed.managerUserId,
			external_subject: seed.manager.subject,
			email: seed.manager.email,
			invitation_organization_id: seed.organizationOneId,
			invitation_role: "staff",
			invitation_token_hash: invitation.tokenHash,
			invitation_accepted_at: null,
		} );
	} );

	it( "uses one connection and clears transaction-local context after rollback", async () => {
		const temporaryShopName = `Rollback ${randomUUID()}`;
		let rolledBackBackendPid: number | undefined;

		await expect(
			singleConnectionRuntime.runAsActor(
				{ principal: seed.owner, organizationId: seed.organizationOneId },
				async ( { transaction } ) => {
					const firstBackend = await transaction.query<{ pid: number }>(
						"SELECT pg_backend_pid() AS pid",
					);
					const context = await transaction.query<{ organization_id: string }>(
						"SELECT app_current_actor_organization_id() AS organization_id",
					);
					const secondBackend = await transaction.query<{ pid: number }>(
						"SELECT pg_backend_pid() AS pid",
					);
					rolledBackBackendPid = firstBackend.rows[0].pid;
					expect( context.rows[0].organization_id ).toBe( seed.organizationOneId );
					expect( secondBackend.rows[0].pid ).toBe( rolledBackBackendPid );
					await transaction.query( "INSERT INTO shops (organization_id, name) VALUES ($1, $2)", [
						seed.organizationOneId,
						temporaryShopName,
					] );
					throw new Error( "rollback-test" );
				},
			),
		).rejects.toThrow( "rollback-test" );

		const persisted = await migrationPool.query(
			"SELECT id FROM shops WHERE organization_id = $1 AND name = $2",
			[seed.organizationOneId, temporaryShopName],
		);
		expect( persisted.rows ).toEqual( [] );

		const cleanup = await singleConnectionRuntime.runAsPrincipal(
			{ subject: `cleanup-${randomUUID()}`, email: "cleanup@example.com" },
			async ( { transaction } ) => {
				const result = await transaction.query<{
					pid: number;
					organization_id: string | null;
					role: string | null;
					shop_ids: string | null;
				}>(
					`SELECT
						pg_backend_pid() AS pid,
						NULLIF(current_setting('app.actor_organization_id', true), '') AS organization_id,
						NULLIF(current_setting('app.actor_role', true), '') AS role,
						NULLIF(current_setting('app.actor_shop_ids', true), '') AS shop_ids`,
				);

				return result.rows[0];
			},
		);
		expect( cleanup.pid ).toBe( rolledBackBackendPid );
		expect( cleanup.organization_id ).toBeNull();
		expect( cleanup.role ).toBeNull();
		expect( cleanup.shop_ids ).toBeNull();
	} );

	it( "rolls back every side effect when an invitation is expired", async () => {
		const principal = {
			subject: `expired-${randomUUID()}`,
			email: `expired-${randomUUID()}@example.com`,
		};
		const now = Date.now();
		const invitation = await insertInvitation(
			principal.email,
			new Date( now - 60_000 ),
			seed.shopOneId,
			new Date( now - 120_000 ),
		);

		await expect(
			acceptInvitation( runtimeDatabase.runAsPrincipal, principal, invitation.rawToken ),
		).rejects.toMatchObject( { code: "invitation_expired" } );
		expect( await readFailedAcceptanceState( invitation.invitationId, principal.subject ) ).toEqual( {
			accepted_at: null,
			accepted_by_user_id: null,
			user_exists: false,
			membership_exists: false,
			assignment_exists: false,
			audit_exists: false,
		} );
	} );

	it( "rolls back every side effect when an invitation email mismatches", async () => {
		const principal = {
			subject: `mismatch-${randomUUID()}`,
			email: `actual-${randomUUID()}@example.com`,
		};
		const invitation = await insertInvitation(
			`expected-${randomUUID()}@example.com`,
			new Date( Date.now() + 60_000 ),
			seed.shopOneId,
		);

		await expect(
			acceptInvitation( runtimeDatabase.runAsPrincipal, principal, invitation.rawToken ),
		).rejects.toMatchObject( { code: "invalid_invitation" } );
		expect( await readFailedAcceptanceState( invitation.invitationId, principal.subject ) ).toEqual( {
			accepted_at: null,
			accepted_by_user_id: null,
			user_exists: false,
			membership_exists: false,
			assignment_exists: false,
			audit_exists: false,
		} );
	} );

	it( "accepts a matching invitation atomically and rejects replay", async () => {
		const { rawToken, tokenHash } = createInvitationToken();
		const principal = {
			subject: `invited-${randomUUID()}`,
			email: `invited-${randomUUID()}@example.com`,
		};
		const invitation = await migrationPool.query<{ id: string }>(
			`INSERT INTO invitations (organization_id, invited_email, role, token_hash, expires_at)
			 VALUES ($1, $2, 'staff', $3, now() + interval '7 days')
			 RETURNING id`,
			[seed.organizationOneId, principal.email, tokenHash],
		);
		await migrationPool.query(
			`INSERT INTO invitation_shop_assignments (organization_id, invitation_id, shop_id)
			 VALUES ($1, $2, $3)`,
			[seed.organizationOneId, invitation.rows[0].id, seed.shopOneId],
		);

		const actor = await acceptInvitation( runtimeDatabase.runAsPrincipal, principal, rawToken );

		expect( actor.role ).toBe( "staff" );
		expect( actor.assignedShopIds ).toEqual( [seed.shopOneId] );
		await expect(
			acceptInvitation( runtimeDatabase.runAsPrincipal, principal, rawToken ),
		).rejects.toBeInstanceOf( InvitationError );
	} );
} );

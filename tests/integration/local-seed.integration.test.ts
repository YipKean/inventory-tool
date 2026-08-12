import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { createLocalDatabase } from "@/platform/db/local";
import { seedLocalFoundation } from "@/platform/seed/local-seed";

const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;
const runtimeDatabaseUrl = process.env.RUNTIME_DATABASE_URL;

if ( !migrationDatabaseUrl || !runtimeDatabaseUrl ) {
	throw new Error( "MIGRATION_DATABASE_URL and RUNTIME_DATABASE_URL are required." );
}

const migrationPool = new Pool( { connectionString: migrationDatabaseUrl, max: 1 } );
const runtimeDatabase = createLocalDatabase( runtimeDatabaseUrl, { maxConnections: 1 } );

afterAll( async () => {
	await runtimeDatabase.close();
	await migrationPool.end();
} );

describe( "local Foundation seed", () => {
	it( "is idempotent through runtime-role application services", async () => {
		const suffix = randomUUID();
		const principal = {
			subject: `seed-owner-${suffix}`,
			email: `seed-owner-${suffix}@example.com`,
		};
		const fixture = await migrationPool.query<{
			organization_id: string;
		}>(
			`WITH organization AS (
				INSERT INTO organizations (name) VALUES ($1) RETURNING id
			), application_user AS (
				INSERT INTO app_users (external_subject, email) VALUES ($2, $3) RETURNING id
			), membership AS (
				INSERT INTO memberships (organization_id, user_id, role)
				SELECT organization.id, application_user.id, 'owner'
				FROM organization, application_user
			)
			SELECT id AS organization_id FROM organization`,
			[`Seed organization ${suffix}`, principal.subject, principal.email],
		);
		const organizationId = fixture.rows[0]!.organization_id;
		const input = { organizationId, principal };

		const first = await seedLocalFoundation( runtimeDatabase, input );
		const before = await migrationPool.query<{
			transactions: number;
			movements: number;
			audits: number;
			quantity: string;
			inventory_value: string;
		}>(
			`SELECT
				(SELECT count(*)::int FROM inventory_transactions WHERE organization_id = $1) AS transactions,
				(SELECT count(*)::int FROM inventory_movements WHERE organization_id = $1) AS movements,
				(SELECT count(*)::int FROM audit_events WHERE organization_id = $1) AS audits,
				quantity::text,
				inventory_value::text
			 FROM inventory_balances WHERE organization_id = $1 AND stock_item_id = $2`,
			[organizationId, first.stockItemId],
		);

		const second = await seedLocalFoundation( runtimeDatabase, input );
		const after = await migrationPool.query(
			`SELECT
				(SELECT count(*)::int FROM inventory_transactions WHERE organization_id = $1) AS transactions,
				(SELECT count(*)::int FROM inventory_movements WHERE organization_id = $1) AS movements,
				(SELECT count(*)::int FROM audit_events WHERE organization_id = $1) AS audits,
				quantity::text,
				inventory_value::text
			 FROM inventory_balances WHERE organization_id = $1 AND stock_item_id = $2`,
			[organizationId, first.stockItemId],
		);

		expect( second ).toEqual( first );
		expect( after.rows ).toEqual( before.rows );
		expect( before.rows[0] ).toMatchObject( { quantity: "1000.000000", inventory_value: "6.000000" } );
	} );
} );

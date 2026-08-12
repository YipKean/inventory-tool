import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	archiveStockItem,
	createStockItem,
	listStockItems,
	updateStockItem,
} from "@/modules/catalog/application/catalog";
import { UnitConversionError } from "@/modules/catalog/domain/units";
import { calculateScratchCostForShop } from "@/modules/costing/application/calculator";
import { CostingInputError } from "@/modules/costing/domain/calculator";
import {
	CommandConflictError,
	IdempotencyConflictError,
	postInventory,
} from "@/modules/inventory/application/posting";
import { assertBalanceProjectionMatchesReplay } from "@/modules/inventory/application/replay";
import type { InventoryPostingCommand } from "@/modules/inventory/domain/posting";
import { NegativeInventoryError } from "@/modules/inventory/domain/valuation";
import { PermissionDeniedError } from "@/modules/identity/domain/permissions";
import { createLocalDatabase } from "@/platform/db/local";

type Principal = { subject: string; email: string };

type Seed = {
	organizationOneId: string;
	organizationTwoId: string;
	shopOneId: string;
	shopTwoId: string;
	otherShopId: string;
	owner: Principal;
	ownerUserId: string;
	manager: Principal;
	staff: Principal;
	staffUserId: string;
};

const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;
const runtimeDatabaseUrl = process.env.RUNTIME_DATABASE_URL;
const postgresUser = process.env.POSTGRES_USER;
const postgresPassword = process.env.POSTGRES_PASSWORD;

if ( !migrationDatabaseUrl || !runtimeDatabaseUrl || !postgresUser || !postgresPassword ) {
	throw new Error( "Local migration, runtime, and administrator database settings are required." );
}

const adminDatabaseUrl = new URL( runtimeDatabaseUrl );
adminDatabaseUrl.username = postgresUser;
adminDatabaseUrl.password = postgresPassword;
const migrationPool = new Pool( { connectionString: migrationDatabaseUrl, max: 4 } );
const adminPool = new Pool( { connectionString: adminDatabaseUrl.toString(), max: 1 } );
const directRuntimePool = new Pool( { connectionString: runtimeDatabaseUrl, max: 2 } );
const runtimeDatabase = createLocalDatabase( runtimeDatabaseUrl, { maxConnections: 8 } );
let seed: Seed;

async function insertUser( principal: Principal ) {
	const result = await migrationPool.query<{ id: string }>(
		"INSERT INTO app_users (external_subject, email) VALUES ($1, $2) RETURNING id",
		[principal.subject, principal.email],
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

beforeAll( async () => {
	const suffix = randomUUID();
	const organizations = await migrationPool.query<{ id: string }>(
		"INSERT INTO organizations (name) VALUES ($1), ($2) RETURNING id",
		[`Inventory One ${suffix}`, `Inventory Two ${suffix}`],
	);
	const [organizationOneId, organizationTwoId] = organizations.rows.map( ( row ) => row.id );
	const shops = await migrationPool.query<{ id: string; organization_id: string }>(
		`INSERT INTO shops (organization_id, name)
		 VALUES ($1, $3), ($1, $4), ($2, $5)
		 RETURNING id, organization_id`,
		[
			organizationOneId,
			organizationTwoId,
			`Inventory One A ${suffix}`,
			`Inventory One B ${suffix}`,
			`Inventory Two A ${suffix}`,
		],
	);
	const organizationOneShops = shops.rows.filter(
		( shop ) => shop.organization_id === organizationOneId,
	);
	const otherShop = shops.rows.find( ( shop ) => shop.organization_id === organizationTwoId );

	if ( !organizationOneId || !organizationTwoId || !otherShop || organizationOneShops.length !== 2 ) {
		throw new Error( "The Gate 3 integration fixture could not be created." );
	}

	const owner = {
		subject: `inventory-owner-${suffix}`,
		email: `inventory-owner-${suffix}@example.com`,
	};
	const manager = {
		subject: `inventory-manager-${suffix}`,
		email: `inventory-manager-${suffix}@example.com`,
	};
	const staff = {
		subject: `inventory-staff-${suffix}`,
		email: `inventory-staff-${suffix}@example.com`,
	};
	const ownerUserId = await insertUser( owner );
	const managerUserId = await insertUser( manager );
	const staffUserId = await insertUser( staff );
	await insertMembership( organizationOneId, ownerUserId, "owner" );
	const managerMembershipId = await insertMembership( organizationOneId, managerUserId, "manager" );
	const staffMembershipId = await insertMembership( organizationOneId, staffUserId, "staff" );
	await migrationPool.query(
		`INSERT INTO shop_assignments (organization_id, membership_id, shop_id)
		 VALUES ($1, $2, $4), ($1, $3, $4)`,
		[organizationOneId, managerMembershipId, staffMembershipId, organizationOneShops[0].id],
	);

	seed = {
		organizationOneId,
		organizationTwoId,
		shopOneId: organizationOneShops[0].id,
		shopTwoId: organizationOneShops[1].id,
		otherShopId: otherShop.id,
		owner,
		ownerUserId,
		manager,
		staff,
		staffUserId,
	};
} );

afterAll( async () => {
	await runtimeDatabase.close();
	await directRuntimePool.end();
	await migrationPool.end();
	await adminPool.end();
} );

function createItem( principal: Principal, shopId: string, label: string ) {
	return runtimeDatabase.runAsActor(
		{ principal, organizationId: seed.organizationOneId },
		( { actor, transaction } ) =>
			createStockItem( transaction, actor, {
				shopId,
				name: `${label} ${randomUUID()}`,
				sku: `${label}-${randomUUID()}`,
				dimension: "mass",
				preferredDisplayUnitCode: "kg",
				lowStockThreshold: { quantity: "1.5", unitCode: "kg" },
			} ),
	);
}

function posting(
	shopId: string,
	stockItemId: string,
	quantityDelta: string,
	inventoryValueDelta: string | null,
	overrides: Partial<InventoryPostingCommand> = {},
): InventoryPostingCommand {
	return {
		commandId: randomUUID(),
		idempotencyKey: `inventory:${randomUUID()}`,
		shopId,
		sourceType: "opening",
		sourceId: randomUUID(),
		effectiveAt: new Date().toISOString(),
		lines: [{ stockItemId, quantityDelta, inventoryValueDelta }],
		...overrides,
	};
}

function postAs( principal: Principal, command: InventoryPostingCommand ) {
	return runtimeDatabase.runAsActor(
		{ principal, organizationId: seed.organizationOneId },
		( { actor, transaction } ) => postInventory( transaction, actor, command ),
	);
}

async function expectActorSqlDenied(
	principal: Principal,
	sql: string,
	parameters: readonly unknown[],
) {
	await expect(
		runtimeDatabase.runAsActor(
			{ principal, organizationId: seed.organizationOneId },
			( { transaction } ) => transaction.query( sql, parameters ),
		),
	).rejects.toMatchObject( { code: "42501" } );
}

async function expectActorSqlError(
	principal: Principal,
	sql: string,
	parameters: readonly unknown[],
	code: string,
) {
	await expect(
		runtimeDatabase.runAsActor(
			{ principal, organizationId: seed.organizationOneId },
			( { transaction } ) => transaction.query( sql, parameters ),
		),
	).rejects.toMatchObject( { code } );
}

async function balance( stockItemId: string ) {
	const result = await migrationPool.query<{
		quantity: string;
		inventory_value: string | null;
		average_unit_cost: string | null;
		version: string;
	}>(
		`SELECT quantity::text, inventory_value::text, average_unit_cost::text, version::text
		 FROM inventory_balances WHERE stock_item_id = $1`,
		[stockItemId],
	);

	return result.rows[0];
}

async function withTimeout<Result>( promise: Promise<Result>, timeoutMilliseconds: number ) {
	let timeout: ReturnType<typeof setTimeout> | undefined;
	const bounded = new Promise<never>( ( _resolve, reject ) => {
		timeout = setTimeout( () => reject( new Error( "concurrency-timeout" ) ), timeoutMilliseconds );
	} );

	try {
		return await Promise.race( [promise, bounded] );
	} finally {
		if ( timeout ) {
			clearTimeout( timeout );
		}
	}
}

describe( "Gate 3 catalog and inventory contracts", () => {
	it( "installs immutable units, forced RLS, invoker replay, and ledger triggers", async () => {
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
					"units",
					"stock_item_families",
					"stock_items",
					"inventory_transactions",
					"inventory_movements",
					"inventory_balances",
					"idempotency_records",
				],
			],
		);
		const units = await directRuntimePool.query<{
			code: string;
			dimension: string;
			to_base_factor: string;
			is_canonical: boolean;
		}>( "SELECT code, dimension, to_base_factor::text, is_canonical FROM units ORDER BY code" );
		const view = await migrationPool.query<{ reloptions: string[] }>(
			"SELECT reloptions FROM pg_class WHERE oid = 'public.inventory_balance_replay'::regclass",
		);
		const triggers = await migrationPool.query<{ tgname: string }>(
			`SELECT tgname FROM pg_trigger
			 WHERE NOT tgisinternal
			 AND tgname = ANY($1::text[])
			 ORDER BY tgname`,
			[["units_immutable", "inventory_transactions_immutable", "inventory_movements_immutable"]],
		);
		const tableUpdates = await migrationPool.query<{ table_name: string }>(
			`SELECT table_name FROM information_schema.table_privileges
			 WHERE grantee = 'stock_tooling_runtime'
			 AND table_schema = 'public'
			 AND table_name = ANY($1::text[])
			 AND privilege_type = 'UPDATE'`,
			[
				[
					"stock_items",
					"inventory_transactions",
					"inventory_movements",
					"inventory_balances",
					"idempotency_records",
				],
			],
		);
		const columnUpdates = await migrationPool.query<{
			table_name: string;
			column_name: string;
		}>(
			`SELECT table_name, column_name FROM information_schema.column_privileges
			 WHERE grantee = 'stock_tooling_runtime'
			 AND table_schema = 'public'
			 AND table_name = ANY($1::text[])
			 AND privilege_type = 'UPDATE'
			 ORDER BY table_name, column_name`,
			[
				[
					"stock_items",
					"inventory_transactions",
					"inventory_movements",
					"inventory_balances",
					"idempotency_records",
				],
			],
		);

		expect( protectedTables.rows ).toHaveLength( 7 );
		expect(
			protectedTables.rows.every(
				( table ) =>
					table.relrowsecurity &&
					table.relforcerowsecurity &&
					table.owner === "stock_tooling_migrator",
			),
		).toBe( true );
		expect( units.rows ).toEqual( [
			{ code: "each", dimension: "count", to_base_factor: "1.000000000000", is_canonical: true },
			{ code: "g", dimension: "mass", to_base_factor: "1.000000000000", is_canonical: true },
			{ code: "kg", dimension: "mass", to_base_factor: "1000.000000000000", is_canonical: false },
			{ code: "l", dimension: "volume", to_base_factor: "1000.000000000000", is_canonical: false },
			{ code: "mg", dimension: "mass", to_base_factor: "0.001000000000", is_canonical: false },
			{ code: "ml", dimension: "volume", to_base_factor: "1.000000000000", is_canonical: true },
		] );
		expect( view.rows[0].reloptions ).toContain( "security_invoker=true" );
		expect( triggers.rows.map( ( trigger ) => trigger.tgname ) ).toEqual( [
			"inventory_movements_immutable",
			"inventory_transactions_immutable",
			"units_immutable",
		] );
		expect( tableUpdates.rows ).toEqual( [] );
		expect( columnUpdates.rows ).toEqual( [
			{ table_name: "idempotency_records", column_name: "result" },
			{ table_name: "idempotency_records", column_name: "status" },
			{ table_name: "idempotency_records", column_name: "transaction_id" },
			{ table_name: "idempotency_records", column_name: "updated_at" },
			{ table_name: "inventory_balances", column_name: "average_unit_cost" },
			{ table_name: "inventory_balances", column_name: "inventory_value" },
			{ table_name: "inventory_balances", column_name: "quantity" },
			{ table_name: "inventory_balances", column_name: "updated_at" },
			{ table_name: "inventory_balances", column_name: "version" },
			{ table_name: "stock_items", column_name: "archived_at" },
			{ table_name: "stock_items", column_name: "description" },
			{ table_name: "stock_items", column_name: "low_stock_threshold" },
			{ table_name: "stock_items", column_name: "name" },
			{ table_name: "stock_items", column_name: "preferred_display_unit_code" },
			{ table_name: "stock_items", column_name: "sku" },
			{ table_name: "stock_items", column_name: "updated_at" },
		] );
		await expect(
			directRuntimePool.query( "UPDATE units SET to_base_factor = 2 WHERE code = 'g'" ),
		).rejects.toMatchObject( { code: "42501" } );
		const migrationUpdate = await migrationPool.query(
			"UPDATE units SET to_base_factor = 2 WHERE code = 'g'",
		);
		expect( migrationUpdate.rowCount ).toBe( 0 );
		await expect(
			adminPool.query( "UPDATE units SET to_base_factor = 2 WHERE code = 'g'" ),
		).rejects.toMatchObject( { code: "55000" } );
	} );

	it( "enforces catalog roles and authoritative shop context", async () => {
		const ownerItem = await createItem( seed.owner, seed.shopTwoId, "Owner item" );
		const managerItem = await createItem( seed.manager, seed.shopOneId, "Manager item" );

		expect( ownerItem.shop_id ).toBe( seed.shopTwoId );
		expect( managerItem.shop_id ).toBe( seed.shopOneId );
		expect( managerItem.base_unit_code ).toBe( "g" );
		expect( managerItem.low_stock_threshold ).toBe( "1500.000000" );
		await expect(
			createItem( seed.manager, seed.shopTwoId, "Forbidden manager" ),
		).rejects.toBeInstanceOf( PermissionDeniedError );
		await expect( createItem( seed.staff, seed.shopOneId, "Forbidden staff" ) ).rejects.toBeInstanceOf(
			PermissionDeniedError,
		);
		await expect(
			createItem( seed.owner, seed.otherShopId, "Cross organization" ),
		).rejects.toMatchObject( {
			code: "catalog_validation_error",
		} );

		const staffVisible = await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { actor, transaction } ) => listStockItems( transaction, actor, seed.shopOneId ),
		);
		expect( staffVisible.rows.map( ( item ) => item.id ) ).toContain( managerItem.id );
		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.staff, organizationId: seed.organizationOneId },
				( { actor, transaction } ) => listStockItems( transaction, actor, seed.shopTwoId ),
			),
		).rejects.toBeInstanceOf( PermissionDeniedError );
	} );

	it( "allows only mutable catalog fields and prevents active normalized duplicates", async () => {
		const duplicateName = `Duplicate ${randomUUID()}`;
		const duplicateSku = `SKU-${randomUUID()}`;
		const item = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				createStockItem( transaction, actor, {
					shopId: seed.shopOneId,
					name: duplicateName,
					sku: duplicateSku,
					dimension: "mass",
					preferredDisplayUnitCode: "g",
				} ),
		);

		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.manager, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					createStockItem( transaction, actor, {
						shopId: seed.shopOneId,
						name: `  ${duplicateName.toUpperCase()}  `,
						sku: `different-${randomUUID()}`,
						dimension: "mass",
						preferredDisplayUnitCode: "g",
					} ),
			),
		).rejects.toMatchObject( { code: "23505" } );
		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.manager, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					createStockItem( transaction, actor, {
						shopId: seed.shopOneId,
						name: `Different ${randomUUID()}`,
						sku: duplicateSku.toLowerCase(),
						dimension: "mass",
						preferredDisplayUnitCode: "g",
					} ),
			),
		).rejects.toMatchObject( { code: "23505" } );

		const updated = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				updateStockItem( transaction, actor, {
					shopId: seed.shopOneId,
					stockItemId: item.id,
					name: `Updated ${randomUUID()}`,
					description: "Exact catalog update",
					preferredDisplayUnitCode: "kg",
					lowStockThreshold: { quantity: "2", unitCode: "kg" },
				} ),
		);
		expect( updated.low_stock_threshold ).toBe( "2000.000000" );
		expect( updated.preferred_display_unit_code ).toBe( "kg" );
		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.staff, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					updateStockItem( transaction, actor, {
						shopId: seed.shopOneId,
						stockItemId: item.id,
						name: "Forbidden",
					} ),
			),
		).rejects.toBeInstanceOf( PermissionDeniedError );

		for ( const [column, value] of [
			["organization_id", seed.organizationTwoId],
			["shop_id", seed.shopTwoId],
			["family_id", randomUUID()],
			["dimension", "volume"],
			["base_unit_code", "ml"],
		] as const ) {
			await expectActorSqlDenied(
				seed.owner,
				`UPDATE stock_items SET ${column} = $2 WHERE id = $1`,
				[item.id, value],
			);
		}

		const archived = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { actor, transaction } ) => archiveStockItem( transaction, actor, seed.shopOneId, item.id ),
		);
		expect( archived.archived_at ).toBeInstanceOf( Date );
		const immutable = await migrationPool.query<{
			organization_id: string;
			shop_id: string;
			family_id: string;
			dimension: string;
			base_unit_code: string;
		}>(
			`SELECT organization_id, shop_id, family_id, dimension, base_unit_code
			 FROM stock_items WHERE id = $1`,
			[item.id],
		);
		expect( immutable.rows[0] ).toEqual( {
			organization_id: seed.organizationOneId,
			shop_id: seed.shopOneId,
			family_id: item.family_id,
			dimension: "mass",
			base_unit_code: "g",
		} );
	} );

	it( "never persists a rounded substitute for an unrepresentable threshold", async () => {
		const rejectedName = `Unrepresentable threshold ${randomUUID()}`;

		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.manager, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					createStockItem( transaction, actor, {
						shopId: seed.shopOneId,
						name: rejectedName,
						dimension: "mass",
						preferredDisplayUnitCode: "g",
						lowStockThreshold: { quantity: "0.0005", unitCode: "mg" },
					} ),
			),
		).rejects.toBeInstanceOf( UnitConversionError );
		const rejected = await migrationPool.query<{ count: number }>(
			"SELECT count(*)::int AS count FROM stock_items WHERE name = $1",
			[rejectedName],
		);
		expect( rejected.rows[0].count ).toBe( 0 );

		const exact = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				createStockItem( transaction, actor, {
					shopId: seed.shopOneId,
					name: `Exact threshold ${randomUUID()}`,
					dimension: "mass",
					preferredDisplayUnitCode: "g",
					lowStockThreshold: { quantity: "0.001", unitCode: "mg" },
				} ),
		);
		expect( exact.low_stock_threshold ).toBe( "0.000001" );
	} );

	it( "persists exact initial and multiple-price weighted averages with actor audit linkage", async () => {
		const item = await createItem( seed.manager, seed.shopOneId, "Weighted item" );
		const first = posting( seed.shopOneId, item.id, "100", "600" );
		const second = posting( seed.shopOneId, item.id, "100", "1000" );
		const firstResult = await postAs( seed.staff, first );
		const secondResult = await postAs( seed.staff, second );

		expect( firstResult.balances[0] ).toMatchObject( {
			quantity: "100",
			inventoryValue: "600",
			averageUnitCost: "6",
			version: 1,
		} );
		expect( secondResult.balances[0] ).toMatchObject( {
			quantity: "200",
			inventoryValue: "1600",
			averageUnitCost: "8",
			version: 2,
		} );
		expect( await balance( item.id ) ).toEqual( {
			quantity: "200.000000",
			inventory_value: "1600.000000",
			average_unit_cost: "8.000000000000",
			version: "2",
		} );

		const facts = await migrationPool.query<{
			quantity_delta: string;
			inventory_value_delta: string | null;
			unit_cost_snapshot: string | null;
			actor_user_id: string;
		}>(
			`SELECT
				quantity_delta::text,
				inventory_value_delta::text,
				unit_cost_snapshot::text,
				actor_user_id
			 FROM inventory_movements
			 WHERE stock_item_id = $1
			 ORDER BY created_at, id`,
			[item.id],
		);
		expect( facts.rows ).toEqual( [
			{
				quantity_delta: "100.000000",
				inventory_value_delta: "600.000000",
				unit_cost_snapshot: "6.000000000000",
				actor_user_id: seed.staffUserId,
			},
			{
				quantity_delta: "100.000000",
				inventory_value_delta: "1000.000000",
				unit_cost_snapshot: "10.000000000000",
				actor_user_id: seed.staffUserId,
			},
		] );
		const audits = await migrationPool.query<{ actor_user_id: string }>(
			`SELECT actor_user_id FROM audit_events
			 WHERE entity_id = ANY($1::uuid[])
			 AND event_type = 'inventory.posted'
			 ORDER BY occurred_at, id`,
			[[firstResult.transactionId, secondResult.transactionId]],
		);
		expect( audits.rows ).toEqual( [
			{ actor_user_id: seed.staffUserId },
			{ actor_user_id: seed.staffUserId },
		] );
	} );

	it( "keeps free stock known, resets exact zero state, and preserves unknown cost", async () => {
		const freeItem = await createItem( seed.manager, seed.shopOneId, "Free item" );
		await postAs( seed.staff, posting( seed.shopOneId, freeItem.id, "10", "0" ) );
		expect( await balance( freeItem.id ) ).toMatchObject( {
			quantity: "10.000000",
			inventory_value: "0.000000",
			average_unit_cost: "0.000000000000",
		} );
		await postAs( seed.staff, posting( seed.shopOneId, freeItem.id, "-10", null ) );
		expect( await balance( freeItem.id ) ).toEqual( {
			quantity: "0.000000",
			inventory_value: "0.000000",
			average_unit_cost: null,
			version: "2",
		} );

		const unknownItem = await createItem( seed.manager, seed.shopOneId, "Unknown item" );
		await postAs( seed.staff, posting( seed.shopOneId, unknownItem.id, "5", null ) );
		expect( await balance( unknownItem.id ) ).toMatchObject( {
			quantity: "5.000000",
			inventory_value: null,
			average_unit_cost: null,
		} );
		await expect(
			postAs( seed.staff, posting( seed.shopOneId, unknownItem.id, "-1", null ) ),
		).rejects.toMatchObject( { code: "unknown_inventory_cost" } );
	} );

	it( "rejects negative multi-item posting without leaving any atomic side effect", async () => {
		const firstItem = await createItem( seed.manager, seed.shopOneId, "Rollback positive" );
		const secondItem = await createItem( seed.manager, seed.shopOneId, "Rollback negative" );
		const command = posting( seed.shopOneId, firstItem.id, "10", "10", {
			lines: [
				{ stockItemId: firstItem.id, quantityDelta: "10", inventoryValueDelta: "10" },
				{ stockItemId: secondItem.id, quantityDelta: "-1", inventoryValueDelta: null },
			],
		} );

		await expect( postAs( seed.staff, command ) ).rejects.toBeInstanceOf( NegativeInventoryError );
		const state = await migrationPool.query<{
			idempotency_count: number;
			transaction_count: number;
			movement_count: number;
			balance_count: number;
			audit_count: number;
		}>(
			`SELECT
				(SELECT count(*)::int FROM idempotency_records WHERE command_id = $1) AS idempotency_count,
				(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $1) AS transaction_count,
				(SELECT count(*)::int FROM inventory_movements WHERE command_id = $1) AS movement_count,
				(SELECT count(*)::int FROM inventory_balances WHERE stock_item_id = ANY($2::uuid[])) AS balance_count,
				(SELECT count(*)::int FROM audit_events WHERE metadata ->> 'commandId' = $1::text) AS audit_count`,
			[command.commandId, [firstItem.id, secondItem.id]],
		);
		expect( state.rows[0] ).toEqual( {
			idempotency_count: 0,
			transaction_count: 0,
			movement_count: 0,
			balance_count: 0,
			audit_count: 0,
		} );
	} );

	it( "returns completed idempotent results and rejects key or command reuse", async () => {
		const item = await createItem( seed.manager, seed.shopOneId, "Idempotent item" );
		const command = posting( seed.shopOneId, item.id, "4", "12" );
		const first = await postAs( seed.staff, command );
		const retry = await postAs( seed.staff, command );

		expect( retry ).toEqual( first );
		await expect(
			postAs( seed.staff, {
				...command,
				lines: [{ stockItemId: item.id, quantityDelta: "5", inventoryValueDelta: "12" }],
			} ),
		).rejects.toBeInstanceOf( IdempotencyConflictError );
		await expect(
			postAs( seed.staff, {
				...command,
				idempotencyKey: `different:${randomUUID()}`,
			} ),
		).rejects.toBeInstanceOf( CommandConflictError );

		const counts = await migrationPool.query<{
			idempotency_count: number;
			transaction_count: number;
			movement_count: number;
		}>(
			`SELECT
				(SELECT count(*)::int FROM idempotency_records WHERE command_id = $1) AS idempotency_count,
				(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $1) AS transaction_count,
				(SELECT count(*)::int FROM inventory_movements WHERE command_id = $1) AS movement_count`,
			[command.commandId],
		);
		expect( counts.rows[0] ).toEqual( {
			idempotency_count: 1,
			transaction_count: 1,
			movement_count: 1,
		} );
	} );

	it( "serializes concurrent duplicate submissions into one movement", async () => {
		const item = await createItem( seed.manager, seed.shopOneId, "Concurrent duplicate" );
		const command = posting( seed.shopOneId, item.id, "2", "8" );
		const [first, second] = await Promise.all( [
			postAs( seed.staff, command ),
			postAs( seed.staff, command ),
		] );

		expect( second ).toEqual( first );
		const count = await migrationPool.query<{ movement_count: number }>(
			"SELECT count(*)::int AS movement_count FROM inventory_movements WHERE command_id = $1",
			[command.commandId],
		);
		expect( count.rows[0].movement_count ).toBe( 1 );
		expect( await balance( item.id ) ).toMatchObject( { quantity: "2.000000", version: "1" } );
	} );

	it( "serializes concurrent first and mixed-price inflows without lost updates", async () => {
		const item = await createItem( seed.manager, seed.shopOneId, "Concurrent weighted" );
		const first = posting( seed.shopOneId, item.id, "10", "20" );
		const second = posting( seed.shopOneId, item.id, "5", "25" );

		await Promise.all( [postAs( seed.staff, first ), postAs( seed.staff, second )] );
		expect( await balance( item.id ) ).toEqual( {
			quantity: "15.000000",
			inventory_value: "45.000000",
			average_unit_cost: "3.000000000000",
			version: "2",
		} );
		const facts = await migrationPool.query<{ count: number }>(
			"SELECT count(*)::int AS count FROM inventory_movements WHERE stock_item_id = $1",
			[item.id],
		);
		expect( facts.rows[0].count ).toBe( 2 );
	} );

	it( "completes opposite-order multi-item commands without deadlock or lost updates", async () => {
		const firstItem = await createItem( seed.manager, seed.shopOneId, "Opposite order one" );
		const secondItem = await createItem( seed.manager, seed.shopOneId, "Opposite order two" );
		const firstCommand = posting( seed.shopOneId, firstItem.id, "10", "20", {
			lines: [
				{ stockItemId: firstItem.id, quantityDelta: "10", inventoryValueDelta: "20" },
				{ stockItemId: secondItem.id, quantityDelta: "5", inventoryValueDelta: "15" },
			],
		} );
		const secondCommand = posting( seed.shopOneId, secondItem.id, "5", "25", {
			lines: [
				{ stockItemId: secondItem.id, quantityDelta: "5", inventoryValueDelta: "25" },
				{ stockItemId: firstItem.id, quantityDelta: "10", inventoryValueDelta: "60" },
			],
		} );

		await withTimeout(
			Promise.all( [postAs( seed.staff, firstCommand ), postAs( seed.staff, secondCommand )] ),
			5_000,
		);
		expect( await balance( firstItem.id ) ).toEqual( {
			quantity: "20.000000",
			inventory_value: "80.000000",
			average_unit_cost: "4.000000000000",
			version: "2",
		} );
		expect( await balance( secondItem.id ) ).toEqual( {
			quantity: "10.000000",
			inventory_value: "40.000000",
			average_unit_cost: "4.000000000000",
			version: "2",
		} );
		const facts = await migrationPool.query<{
			command_id: string;
			sequence: number;
			stock_item_id: string;
		}>(
			`SELECT command_id, sequence, stock_item_id
			 FROM inventory_movements
			 WHERE command_id = ANY($1::uuid[])
			 ORDER BY command_id, sequence`,
			[[firstCommand.commandId, secondCommand.commandId]],
		);
		expect( facts.rows ).toHaveLength( 4 );
		for ( const commandId of [firstCommand.commandId, secondCommand.commandId].sort() ) {
			const itemOrder = facts.rows
				.filter( ( movement ) => movement.command_id === commandId )
				.map( ( movement ) => movement.stock_item_id );
			expect( itemOrder ).toEqual( [...itemOrder].sort() );
		}
		await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				assertBalanceProjectionMatchesReplay( transaction, actor, seed.shopOneId ),
		);
	} );

	it( "rolls back a completed posting when later actor work throws", async () => {
		const firstItem = await createItem( seed.manager, seed.shopOneId, "Late rollback one" );
		const secondItem = await createItem( seed.manager, seed.shopOneId, "Late rollback two" );
		const command = posting( seed.shopOneId, firstItem.id, "3", "9", {
			lines: [
				{ stockItemId: firstItem.id, quantityDelta: "3", inventoryValueDelta: "9" },
				{ stockItemId: secondItem.id, quantityDelta: "4", inventoryValueDelta: "8" },
			],
		} );

		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.staff, organizationId: seed.organizationOneId },
				async ( { actor, transaction } ) => {
					await postInventory( transaction, actor, command );
					throw new Error( "late-rollback" );
				},
			),
		).rejects.toThrow( "late-rollback" );
		const state = await migrationPool.query<{
			idempotency_count: number;
			transaction_count: number;
			movement_count: number;
			balance_count: number;
			audit_count: number;
		}>(
			`SELECT
				(SELECT count(*)::int FROM idempotency_records WHERE command_id = $1) AS idempotency_count,
				(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $1) AS transaction_count,
				(SELECT count(*)::int FROM inventory_movements WHERE command_id = $1) AS movement_count,
				(SELECT count(*)::int FROM inventory_balances WHERE stock_item_id = ANY($2::uuid[])) AS balance_count,
				(SELECT count(*)::int FROM audit_events WHERE metadata ->> 'commandId' = $1::text) AS audit_count`,
			[command.commandId, [firstItem.id, secondItem.id]],
		);
		expect( state.rows[0] ).toEqual( {
			idempotency_count: 0,
			transaction_count: 0,
			movement_count: 0,
			balance_count: 0,
			audit_count: 0,
		} );
	} );

	it( "rejects malformed ledger facts, mismatched completion links, and negative projections", async () => {
		const item = await createItem( seed.manager, seed.shopOneId, "Integrity attacks" );
		const command = posting( seed.shopOneId, item.id, "10", "20" );
		const result = await postAs( seed.staff, command );
		const parentResult = await migrationPool.query<{
			id: string;
			organization_id: string;
			shop_id: string;
			command_id: string;
			idempotency_key: string;
			source_type: string;
			source_id: string;
			actor_user_id: string;
			effective_at: Date;
		}>(
			`SELECT id, organization_id, shop_id, command_id, idempotency_key,
				source_type, source_id, actor_user_id, effective_at
			 FROM inventory_transactions
			 WHERE id = $1`,
			[result.transactionId],
		);
		const parent = parentResult.rows[0];
		const insertMovement = `INSERT INTO inventory_movements (
			transaction_id, command_id, source_type, source_id, sequence,
			organization_id, shop_id, stock_item_id, quantity_delta,
			inventory_value_delta, unit_cost_snapshot, actor_user_id, effective_at
		) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`;
		const validMovement: readonly unknown[] = [
			parent.id,
			parent.command_id,
			parent.source_type,
			parent.source_id,
			100,
			parent.organization_id,
			parent.shop_id,
			item.id,
			"1",
			"1",
			"1",
			parent.actor_user_id,
			parent.effective_at,
		];

		await expectActorSqlError(
			seed.staff,
			insertMovement,
			validMovement.with( 3, `mismatched-${randomUUID()}` ),
			"23503",
		);
		await expectActorSqlError( seed.staff, insertMovement, validMovement.with( 9, null ), "23514" );
		await expectActorSqlError(
			seed.staff,
			insertMovement,
			validMovement.with( 8, "-1" ).with( 9, null ).with( 10, null ),
			"23514",
		);
		await expectActorSqlError(
			seed.staff,
			insertMovement,
			validMovement.with( 8, "-1" ).with( 9, "1" ),
			"23514",
		);
		await expect(
			adminPool.query( insertMovement, validMovement.with( 3, `admin-mismatch-${randomUUID()}` ) ),
		).rejects.toMatchObject( { code: "23503" } );
		await expect(
			adminPool.query( insertMovement, validMovement.with( 8, "-1" ).with( 9, null ).with( 10, null ) ),
		).rejects.toMatchObject( { code: "23514" } );

		for ( const [column, value] of [
			["quantity", "-1"],
			["inventory_value", "-1"],
			["average_unit_cost", "-1"],
		] as const ) {
			await expectActorSqlError(
				seed.staff,
				`UPDATE inventory_balances SET ${column} = $1 WHERE stock_item_id = $2`,
				[value, item.id],
				"23514",
			);
		}
		await expect(
			adminPool.query( "UPDATE inventory_balances SET quantity = '-1' WHERE stock_item_id = $1", [
				item.id,
			] ),
		).rejects.toMatchObject( { code: "23514" } );

		const insertCompletedIdempotency = `INSERT INTO idempotency_records (
			organization_id, shop_id, idempotency_key, command_id, request_fingerprint,
			status, transaction_id, result
		) VALUES ($1, $2, $3, $4, $5, 'completed', $6, '{}'::jsonb)`;
		const mismatchedIdempotency = [
			seed.organizationOneId,
			seed.shopOneId,
			`integrity:${randomUUID()}`,
			randomUUID(),
			"a".repeat( 64 ),
			parent.id,
		] as const;
		await expectActorSqlError(
			seed.staff,
			insertCompletedIdempotency,
			mismatchedIdempotency,
			"23503",
		);
		await expect(
			adminPool.query( insertCompletedIdempotency, [
				...mismatchedIdempotency.with( 2, `admin-integrity:${randomUUID()}` ).with( 3, randomUUID() ),
			] ),
		).rejects.toMatchObject( { code: "23503" } );

		const facts = await migrationPool.query<{
			movement_count: number;
			idempotency_count: number;
		}>(
			`SELECT
				(SELECT count(*)::int FROM inventory_movements WHERE transaction_id = $1) AS movement_count,
				(SELECT count(*)::int FROM idempotency_records WHERE transaction_id = $1) AS idempotency_count`,
			[parent.id],
		);
		expect( facts.rows[0] ).toEqual( { movement_count: 1, idempotency_count: 1 } );
		expect( await balance( item.id ) ).toEqual( {
			quantity: "10.000000",
			inventory_value: "20.000000",
			average_unit_cost: "2.000000000000",
			version: "1",
		} );
		await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				assertBalanceProjectionMatchesReplay( transaction, actor, seed.shopOneId ),
		);
	} );

	it( "blocks ledger mutation even for privileged callers and matches full replay", async () => {
		const item = await createItem( seed.manager, seed.shopOneId, "Immutable ledger" );
		const result = await postAs( seed.staff, posting( seed.shopOneId, item.id, "12.5", "25" ) );
		const movement = await migrationPool.query<{ id: string }>(
			"SELECT id FROM inventory_movements WHERE transaction_id = $1",
			[result.transactionId],
		);
		const movementId = movement.rows[0].id;

		await expectActorSqlDenied(
			seed.staff,
			"UPDATE inventory_movements SET source_id = 'changed' WHERE id = $1",
			[movementId],
		);
		await expectActorSqlDenied( seed.staff, "DELETE FROM inventory_movements WHERE id = $1", [
			movementId,
		] );
		await expectActorSqlDenied(
			seed.staff,
			"UPDATE inventory_transactions SET source_id = 'changed' WHERE id = $1",
			[result.transactionId],
		);
		await expectActorSqlDenied( seed.staff, "DELETE FROM inventory_transactions WHERE id = $1", [
			result.transactionId,
		] );
		await expect(
			adminPool.query( "UPDATE inventory_movements SET source_id = 'changed' WHERE id = $1", [
				movementId,
			] ),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "DELETE FROM inventory_movements WHERE id = $1", [movementId] ),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "UPDATE inventory_transactions SET source_id = 'changed' WHERE id = $1", [
				result.transactionId,
			] ),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "DELETE FROM inventory_transactions WHERE id = $1", [result.transactionId] ),
		).rejects.toMatchObject( { code: "55000" } );

		await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				assertBalanceProjectionMatchesReplay( transaction, actor, seed.shopOneId ),
		);
		const comparison = await migrationPool.query<{
			projected_quantity: string;
			replayed_quantity: string;
			projected_value: string;
			replayed_value: string;
			projected_average: string;
			replayed_average: string;
			projected_version: string;
			replayed_version: string;
		}>(
			`SELECT
				balances.quantity::text AS projected_quantity,
				replay.quantity::text AS replayed_quantity,
				balances.inventory_value::text AS projected_value,
				replay.inventory_value::text AS replayed_value,
				balances.average_unit_cost::text AS projected_average,
				replay.average_unit_cost::text AS replayed_average,
				balances.version::text AS projected_version,
				replay.version::text AS replayed_version
			 FROM inventory_balances balances
			 JOIN inventory_balance_replay replay ON replay.stock_item_id = balances.stock_item_id
			 WHERE balances.stock_item_id = $1`,
			[item.id],
		);
		expect( comparison.rows[0] ).toEqual( {
			projected_quantity: "12.500000",
			replayed_quantity: "12.500000",
			projected_value: "25.000000",
			replayed_value: "25.000000",
			projected_average: "2.000000000000",
			replayed_average: "2.000000000000",
			projected_version: "1",
			replayed_version: "1",
		} );
	} );

	it( "keeps catalog, facts, balances, idempotency, and replay shop-scoped", async () => {
		const hiddenItem = await createItem( seed.owner, seed.shopTwoId, "Hidden shop item" );
		await postAs( seed.owner, posting( seed.shopTwoId, hiddenItem.id, "3", "9" ) );
		const managerVisibility = await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			async ( { transaction } ) => {
				const catalog = await transaction.query( "SELECT id FROM stock_items WHERE id = $1", [
					hiddenItem.id,
				] );
				const transactions = await transaction.query(
					"SELECT id FROM inventory_transactions WHERE shop_id = $1",
					[seed.shopTwoId],
				);
				const movements = await transaction.query(
					"SELECT id FROM inventory_movements WHERE stock_item_id = $1",
					[hiddenItem.id],
				);
				const balances = await transaction.query(
					"SELECT stock_item_id FROM inventory_balances WHERE stock_item_id = $1",
					[hiddenItem.id],
				);
				const idempotency = await transaction.query(
					"SELECT id FROM idempotency_records WHERE shop_id = $1",
					[seed.shopTwoId],
				);
				const replay = await transaction.query(
					"SELECT stock_item_id FROM inventory_balance_replay WHERE stock_item_id = $1",
					[hiddenItem.id],
				);

				return { catalog, transactions, movements, balances, idempotency, replay };
			},
		);

		for ( const result of Object.values( managerVisibility ) ) {
			expect( result.rows ).toEqual( [] );
		}
		await expect(
			postAs( seed.manager, posting( seed.shopTwoId, hiddenItem.id, "1", "1" ) ),
		).rejects.toBeInstanceOf( PermissionDeniedError );
		const unscoped = await directRuntimePool.query<{
			families: number;
			items: number;
			transactions: number;
			movements: number;
			balances: number;
			idempotency: number;
			replay: number;
		}>(
			`SELECT
				(SELECT count(*)::int FROM stock_item_families) AS families,
				(SELECT count(*)::int FROM stock_items) AS items,
				(SELECT count(*)::int FROM inventory_transactions) AS transactions,
				(SELECT count(*)::int FROM inventory_movements) AS movements,
				(SELECT count(*)::int FROM inventory_balances) AS balances,
				(SELECT count(*)::int FROM idempotency_records) AS idempotency,
				(SELECT count(*)::int FROM inventory_balance_replay) AS replay`,
		);
		expect( unscoped.rows[0] ).toEqual( {
			families: 0,
			items: 0,
			transactions: 0,
			movements: 0,
			balances: 0,
			idempotency: 0,
			replay: 0,
		} );
	} );

	it( "calculates the exact boba fixture without writing any application record", async () => {
		const creamer = await createItem( seed.manager, seed.shopOneId, "Boba creamer" );
		const sugar = await createItem( seed.manager, seed.shopOneId, "Boba sugar" );
		const tea = await createItem( seed.manager, seed.shopOneId, "Boba tea" );
		await postAs( seed.staff, posting( seed.shopOneId, creamer.id, "1000", "6" ) );
		await postAs( seed.staff, posting( seed.shopOneId, sugar.id, "1000", "6" ) );
		await postAs( seed.staff, posting( seed.shopOneId, tea.id, "1000", "26" ) );
		const countSql = `SELECT
			(SELECT count(*)::int FROM stock_item_families) AS families,
			(SELECT count(*)::int FROM stock_items) AS items,
			(SELECT count(*)::int FROM inventory_transactions) AS transactions,
			(SELECT count(*)::int FROM inventory_movements) AS movements,
			(SELECT count(*)::int FROM inventory_balances) AS balances,
			(SELECT count(*)::int FROM idempotency_records) AS idempotency,
			(SELECT count(*)::int FROM audit_events) AS audits`;
		const before = await migrationPool.query( countSql );
		const result = await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				calculateScratchCostForShop( transaction, actor, seed.shopOneId, [
					{ type: "direct", stockItemId: creamer.id, quantity: "20", unitCode: "g" },
					{
						type: "yield",
						stockItemId: sugar.id,
						sourceQuantity: "1",
						sourceUnitCode: "kg",
						outputQuantity: "500",
						outputUnitCode: "ml",
						outputUsed: "40",
						outputUsedUnitCode: "ml",
					},
					{
						type: "yield",
						stockItemId: tea.id,
						sourceQuantity: "100",
						sourceUnitCode: "g",
						outputQuantity: "3000",
						outputUnitCode: "ml",
						outputUsed: "300",
						outputUsedUnitCode: "ml",
					},
				] ),
		);
		const after = await migrationPool.query( countSql );

		expect( result.lines.map( ( line ) => line.cost ) ).toEqual( ["0.12", "0.48", "0.26"] );
		expect( result ).toMatchObject( { knownSubtotal: "0.86", completeTotal: "0.86" } );
		expect( after.rows[0] ).toEqual( before.rows[0] );
	} );

	it( "preserves RM0 and known subtotal when an active item cost is unknown", async () => {
		const free = await createItem( seed.manager, seed.shopOneId, "Calculator free" );
		const unknown = await createItem( seed.manager, seed.shopOneId, "Calculator unknown" );
		await postAs( seed.staff, posting( seed.shopOneId, free.id, "10", "0" ) );
		await postAs( seed.staff, posting( seed.shopOneId, unknown.id, "10", null ) );
		const result = await runtimeDatabase.runAsActor(
			{ principal: seed.staff, organizationId: seed.organizationOneId },
			( { actor, transaction } ) =>
				calculateScratchCostForShop( transaction, actor, seed.shopOneId, [
					{ type: "direct", stockItemId: free.id, quantity: "2", unitCode: "g" },
					{ type: "direct", stockItemId: unknown.id, quantity: "2", unitCode: "g" },
				] ),
		);

		expect( result.lines.map( ( line ) => [line.status, line.cost] ) ).toEqual( [
			["known", "0"],
			["incomplete", null],
		] );
		expect( result ).toMatchObject( {
			status: "incomplete",
			knownSubtotal: "0",
			completeTotal: null,
		} );
	} );

	it( "rejects archived and cross-shop calculator inputs", async () => {
		const archived = await createItem( seed.manager, seed.shopOneId, "Calculator archived" );
		const otherShopItem = await createItem( seed.owner, seed.shopTwoId, "Calculator other shop" );
		await runtimeDatabase.runAsActor(
			{ principal: seed.manager, organizationId: seed.organizationOneId },
			( { actor, transaction } ) => archiveStockItem( transaction, actor, seed.shopOneId, archived.id ),
		);
		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.staff, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					calculateScratchCostForShop( transaction, actor, seed.shopOneId, [
						{ type: "direct", stockItemId: archived.id, quantity: "1", unitCode: "g" },
					] ),
			),
		).rejects.toBeInstanceOf( CostingInputError );
		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.owner, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					calculateScratchCostForShop( transaction, actor, seed.shopOneId, [
						{
							type: "direct",
							stockItemId: otherShopItem.id,
							quantity: "1",
							unitCode: "g",
						},
					] ),
			),
		).rejects.toBeInstanceOf( CostingInputError );
		await expect(
			runtimeDatabase.runAsActor(
				{ principal: seed.manager, organizationId: seed.organizationOneId },
				( { actor, transaction } ) =>
					calculateScratchCostForShop( transaction, actor, seed.shopTwoId, [] ),
			),
		).rejects.toBeInstanceOf( PermissionDeniedError );
	} );
} );

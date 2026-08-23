import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
	cloneStockItem,
	DestinationFamilyExistsError,
} from "@/modules/catalog/application/cloning";
import { archiveStockItem, createStockItem } from "@/modules/catalog/application/catalog";
import { IdempotencyConflictError, postInventory } from "@/modules/inventory/application/posting";
import { InvalidPostingCommandError } from "@/modules/inventory/domain/posting";
import { assertBalanceProjectionMatchesReplay } from "@/modules/inventory/application/replay";
import { listStockStatus } from "@/modules/inventory/application/stock-status";
import { PermissionDeniedError } from "@/modules/identity/domain/permissions";
import {
	createProductionBatchDraft,
	deleteProductionBatchDraft,
	getProductionBatch,
	listProductionBatches,
	postProductionBatch,
	ProductionBatchDraftError,
	ProductionBatchPostingConflictError,
	updateProductionBatchDraft,
} from "@/modules/production/application/batches";
import {
	createReceiptDraft,
	deleteReceiptDraft,
	postReceipt,
	ReceiptPostingConflictError,
	updateReceiptDraft,
} from "@/modules/receiving/application/receipts";
import {
	createStocktakeDraft,
	finalizeStocktake,
	StaleStocktakeError,
	StocktakeDraftError,
	StocktakeFinalizationConflictError,
	updateStocktakeCount,
} from "@/modules/stocktakes/application/stocktakes";
import { createLocalDatabase } from "@/platform/db/local";

type Principal = { subject: string; email: string };

type Seed = {
	organizationId: string;
	otherOrganizationId: string;
	shopOneId: string;
	shopTwoId: string;
	shopThreeId: string;
	owner: Principal;
	managerBoth: Principal;
	managerSource: Principal;
	managerDestination: Principal;
	staff: Principal;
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
		[`Workflow One ${suffix}`, `Workflow Two ${suffix}`],
	);
	const [organizationId, otherOrganizationId] = organizations.rows.map( ( row ) => row.id );
	const shops = await migrationPool.query<{ id: string; organization_id: string }>(
		`INSERT INTO shops (organization_id, name)
		 VALUES ($1, $3), ($1, $4), ($1, $5), ($2, $6)
		 RETURNING id, organization_id`,
		[
			organizationId,
			otherOrganizationId,
			`Workflow One A ${suffix}`,
			`Workflow One B ${suffix}`,
			`Workflow One C ${suffix}`,
			`Workflow Two A ${suffix}`,
		],
	);
	const ownShops = shops.rows.filter( ( shop ) => shop.organization_id === organizationId );

	if ( !organizationId || !otherOrganizationId || ownShops.length !== 3 ) {
		throw new Error( "The Gate 4 integration fixture could not be created." );
	}

	const owner = {
		subject: `workflow-owner-${suffix}`,
		email: `workflow-owner-${suffix}@example.com`,
	};
	const managerBoth = {
		subject: `workflow-manager-both-${suffix}`,
		email: `workflow-manager-both-${suffix}@example.com`,
	};
	const managerSource = {
		subject: `workflow-manager-source-${suffix}`,
		email: `workflow-manager-source-${suffix}@example.com`,
	};
	const managerDestination = {
		subject: `workflow-manager-destination-${suffix}`,
		email: `workflow-manager-destination-${suffix}@example.com`,
	};
	const staff = {
		subject: `workflow-staff-${suffix}`,
		email: `workflow-staff-${suffix}@example.com`,
	};
	const ownerMembershipId = await insertMembership(
		organizationId,
		await insertUser( owner ),
		"owner",
	);
	const bothMembershipId = await insertMembership(
		organizationId,
		await insertUser( managerBoth ),
		"manager",
	);
	const sourceMembershipId = await insertMembership(
		organizationId,
		await insertUser( managerSource ),
		"manager",
	);
	const destinationMembershipId = await insertMembership(
		organizationId,
		await insertUser( managerDestination ),
		"manager",
	);
	const staffMembershipId = await insertMembership(
		organizationId,
		await insertUser( staff ),
		"staff",
	);
	await migrationPool.query(
		`INSERT INTO shop_assignments (organization_id, membership_id, shop_id)
		 VALUES
			($1, $2, $6), ($1, $2, $7),
			($1, $3, $6),
			($1, $4, $7),
			($1, $5, $6)`,
		[
			organizationId,
			bothMembershipId,
			sourceMembershipId,
			destinationMembershipId,
			staffMembershipId,
			ownShops[0].id,
			ownShops[1].id,
		],
	);

	seed = {
		organizationId,
		otherOrganizationId,
		shopOneId: ownShops[0].id,
		shopTwoId: ownShops[1].id,
		shopThreeId: ownShops[2].id,
		owner,
		managerBoth,
		managerSource,
		managerDestination,
		staff,
	};
	void ownerMembershipId;
} );

afterAll( async () => {
	await runtimeDatabase.close();
	await migrationPool.end();
	await adminPool.end();
} );

function runAs<Result>(
	principal: Principal,
	work: Parameters<typeof runtimeDatabase.runAsActor<Result>>[1],
) {
	return runtimeDatabase.runAsActor( { principal, organizationId: seed.organizationId }, work );
}

function createItem(
	principal: Principal,
	shopId: string,
	label: string,
	lowStockThreshold?: string,
) {
	return runAs( principal, ( { actor, transaction } ) =>
		createStockItem( transaction, actor, {
			shopId,
			name: `${label} ${randomUUID()}`,
			sku: `${label}-${randomUUID()}`,
			dimension: "mass",
			preferredDisplayUnitCode: "kg",
			lowStockThreshold: lowStockThreshold ? { quantity: lowStockThreshold, unitCode: "g" } : null,
		} ),
	);
}

function postOpening(
	principal: Principal,
	shopId: string,
	stockItemId: string,
	quantity: string,
	value: string,
) {
	return runAs( principal, ( { actor, transaction } ) =>
		postInventory( transaction, actor, {
			commandId: randomUUID(),
			idempotencyKey: `workflow-opening:${randomUUID()}`,
			shopId,
			sourceType: "opening",
			sourceId: randomUUID(),
			effectiveAt: new Date().toISOString(),
			lines: [{ stockItemId, quantityDelta: quantity, inventoryValueDelta: value }],
		} ),
	);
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

describe( "Gate 4 workflow contracts", () => {
	it( "installs forced RLS, invoker status, narrow grants, and workflow guards", async () => {
		const tables = await migrationPool.query<{
			relname: string;
			relrowsecurity: boolean;
			relforcerowsecurity: boolean;
			owner: string;
		}>(
			`SELECT relname, relrowsecurity, relforcerowsecurity,
				pg_get_userbyid(relowner) AS owner
			 FROM pg_class
			 WHERE relnamespace = 'public'::regnamespace
			 AND relname = ANY($1::text[])
			 ORDER BY relname`,
			[
				[
					"stock_receipts",
					"stock_receipt_lines",
					"stock_item_clones",
					"stocktakes",
					"stocktake_lines",
					"production_batches",
					"production_batch_inputs",
				],
			],
		);
		const view = await migrationPool.query<{ reloptions: string[] }>(
			"SELECT reloptions FROM pg_class WHERE oid = 'public.stock_item_status'::regclass",
		);
		const triggers = await migrationPool.query<{ tgname: string }>(
			`SELECT tgname FROM pg_trigger
			 WHERE NOT tgisinternal
			 AND tgname = ANY($1::text[])
			 ORDER BY tgname`,
			[
				[
					"stock_receipts_guard",
					"stock_receipt_lines_guard",
					"stock_item_clones_validate",
					"stock_item_clones_immutable",
					"stocktakes_guard",
					"stocktake_lines_guard",
					"production_batches_guard",
					"production_batch_inputs_guard",
				],
			],
		);
		const tableUpdates = await migrationPool.query<{ table_name: string }>(
			`SELECT table_name FROM information_schema.table_privileges
			 WHERE grantee = 'stock_tooling_runtime'
			 AND table_schema = 'public'
			 AND table_name = ANY($1::text[])
			 AND privilege_type = 'UPDATE'`,
			[
				[
					"stock_receipts",
					"stock_receipt_lines",
					"stocktakes",
					"stocktake_lines",
					"production_batches",
					"production_batch_inputs",
				],
			],
		);

		expect( tables.rows ).toHaveLength( 7 );
		expect(
			tables.rows.every(
				( table ) =>
					table.relrowsecurity &&
					table.relforcerowsecurity &&
					table.owner === "stock_tooling_migrator",
			),
		).toBe( true );
		expect( view.rows[0].reloptions ).toContain( "security_invoker=true" );
		expect( triggers.rows ).toHaveLength( 8 );
		expect( tableUpdates.rows ).toHaveLength( 0 );
	} );

	it( "rejects generic zero-movement postings before creating any command fact", async () => {
		const commandId = randomUUID();

		await expect(
			runAs( seed.staff, ( { actor, transaction } ) =>
				postInventory( transaction, actor, {
					commandId,
					idempotencyKey: `generic-empty:${randomUUID()}`,
					shopId: seed.shopOneId,
					sourceType: "receipt",
					sourceId: randomUUID(),
					effectiveAt: new Date().toISOString(),
					lines: [],
				} ),
			),
		).rejects.toBeInstanceOf( InvalidPostingCommandError );
		const counts = await migrationPool.query<{
			idempotency_count: number;
			transaction_count: number;
		}>(
			`SELECT
				(SELECT count(*)::int FROM idempotency_records WHERE command_id = $1) AS idempotency_count,
				(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $1) AS transaction_count`,
			[commandId],
		);
		expect( counts.rows[0] ).toEqual( { idempotency_count: 0, transaction_count: 0 } );
	} );

	it( "posts exact pack snapshots idempotently and updates weighted cost", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Receipt weighted" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				supplier: "Supplier One",
				reference: "PO-1",
				receivedAt: "2026-08-12T02:00:00.000Z",
				lines: [
					{
						stockItemId: item.id,
						packCount: "1.5",
						amountPerPack: "2",
						unitCode: "kg",
						pricePerPack: "4",
					},
				],
			} ),
		);
		const snapshots = await migrationPool.query<{
			pack_count: string;
			amount_per_pack: string;
			unit_code: string;
			price_per_pack: string;
			normalized_base_quantity: string;
			total_value: string;
		}>(
			`SELECT pack_count::text, amount_per_pack::text, unit_code, price_per_pack::text,
				normalized_base_quantity::text, total_value::text
			 FROM stock_receipt_lines WHERE receipt_id = $1`,
			[draft.receipt.id],
		);
		expect( snapshots.rows[0] ).toEqual( {
			pack_count: "1.500000",
			amount_per_pack: "2.000000",
			unit_code: "kg",
			price_per_pack: "4.000000",
			normalized_base_quantity: "3000.000000",
			total_value: "6.000000",
		} );

		const command = {
			shopId: seed.shopOneId,
			receiptId: draft.receipt.id,
			commandId: randomUUID(),
			idempotencyKey: `receipt:${randomUUID()}`,
			postedAt: "2026-08-12T02:01:00.000Z",
		};
		const first = await runAs( seed.staff, ( { actor, transaction } ) =>
			postReceipt( transaction, actor, command ),
		);
		const retry = await runAs( seed.staff, ( { actor, transaction } ) =>
			postReceipt( transaction, actor, command ),
		);
		expect( retry ).toEqual( first );
		await expect(
			runAs( seed.staff, ( { actor, transaction } ) =>
				postReceipt( transaction, actor, { ...command, commandId: randomUUID() } ),
			),
		).rejects.toBeInstanceOf( ReceiptPostingConflictError );
		expect( await balance( item.id ) ).toEqual( {
			quantity: "3000.000000",
			inventory_value: "6.000000",
			average_unit_cost: "0.002000000000",
			version: "1",
		} );

		const secondDraft = await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			createReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				receivedAt: "2026-08-12T03:00:00.000Z",
				lines: [
					{
						stockItemId: item.id,
						packCount: "1",
						amountPerPack: "1",
						unitCode: "kg",
						pricePerPack: "4",
					},
				],
			} ),
		);
		await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			postReceipt( transaction, actor, {
				shopId: seed.shopOneId,
				receiptId: secondDraft.receipt.id,
				commandId: randomUUID(),
				idempotencyKey: `receipt:${randomUUID()}`,
			} ),
		);
		expect( await balance( item.id ) ).toEqual( {
			quantity: "4000.000000",
			inventory_value: "10.000000",
			average_unit_cost: "0.002500000000",
			version: "2",
		} );
	} );

	it( "keeps failed receipt posting atomic and enforces shop access", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Receipt rollback" );
		const collisionKey = `receipt-collision:${randomUUID()}`;
		await runAs( seed.staff, ( { actor, transaction } ) =>
			postInventory( transaction, actor, {
				commandId: randomUUID(),
				idempotencyKey: collisionKey,
				shopId: seed.shopOneId,
				sourceType: "opening",
				sourceId: randomUUID(),
				effectiveAt: new Date().toISOString(),
				lines: [{ stockItemId: item.id, quantityDelta: "1", inventoryValueDelta: "1" }],
			} ),
		);
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				receivedAt: new Date().toISOString(),
				lines: [
					{
						stockItemId: item.id,
						packCount: "1",
						amountPerPack: "1",
						unitCode: "g",
						pricePerPack: "2",
					},
				],
			} ),
		);
		const failedCommandId = randomUUID();
		await expect(
			runAs( seed.staff, ( { actor, transaction } ) =>
				postReceipt( transaction, actor, {
					shopId: seed.shopOneId,
					receiptId: draft.receipt.id,
					commandId: failedCommandId,
					idempotencyKey: collisionKey,
				} ),
			),
		).rejects.toBeInstanceOf( IdempotencyConflictError );
		const state = await migrationPool.query<{
			state: string;
			transaction_count: number;
			movement_count: number;
		}>(
			`SELECT
				(SELECT state::text FROM stock_receipts WHERE id = $1) AS state,
				(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $2) AS transaction_count,
				(SELECT count(*)::int FROM inventory_movements WHERE command_id = $2) AS movement_count`,
			[draft.receipt.id, failedCommandId],
		);
		expect( state.rows[0] ).toEqual( { state: "draft", transaction_count: 0, movement_count: 0 } );

		await expect(
			runAs( seed.staff, ( { actor, transaction } ) =>
				createReceiptDraft( transaction, actor, {
					shopId: seed.shopTwoId,
					receivedAt: new Date().toISOString(),
					lines: [],
				} ),
			),
		).rejects.toBeInstanceOf( PermissionDeniedError );
	} );

	it( "updates and deletes drafts while rejecting forged normalized snapshots", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Receipt draft mutation" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				receivedAt: new Date().toISOString(),
				lines: [
					{
						stockItemId: item.id,
						packCount: "1",
						amountPerPack: "1",
						unitCode: "kg",
						pricePerPack: "2",
					},
				],
			} ),
		);
		const line = await migrationPool.query<{ id: string }>(
			"SELECT id FROM stock_receipt_lines WHERE receipt_id = $1",
			[draft.receipt.id],
		);
		await expect(
			runAs( seed.staff, ( { transaction } ) =>
				transaction.query(
					"UPDATE stock_receipt_lines SET normalized_base_quantity = 1 WHERE id = $1",
					[line.rows[0].id],
				),
			),
		).rejects.toMatchObject( { code: "23514" } );
		await runAs( seed.staff, ( { actor, transaction } ) =>
			updateReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				receiptId: draft.receipt.id,
				reference: "UPDATED",
				receivedAt: new Date().toISOString(),
				lines: [
					{
						stockItemId: item.id,
						packCount: "2",
						amountPerPack: "500",
						unitCode: "g",
						pricePerPack: "1",
					},
				],
			} ),
		);
		const updated = await migrationPool.query<{
			reference: string;
			normalized_base_quantity: string;
			total_value: string;
		}>(
			`SELECT r.reference, l.normalized_base_quantity::text, l.total_value::text
			 FROM stock_receipts r
			 JOIN stock_receipt_lines l ON l.receipt_id = r.id
			 WHERE r.id = $1`,
			[draft.receipt.id],
		);
		expect( updated.rows[0] ).toEqual( {
			reference: "UPDATED",
			normalized_base_quantity: "1000.000000",
			total_value: "2.000000",
		} );
		await runAs( seed.staff, ( { actor, transaction } ) =>
			deleteReceiptDraft( transaction, actor, seed.shopOneId, draft.receipt.id ),
		);
		const deleted = await migrationPool.query<{ receipts: number; lines: number }>(
			`SELECT
				(SELECT count(*)::int FROM stock_receipts WHERE id = $1) AS receipts,
				(SELECT count(*)::int FROM stock_receipt_lines WHERE receipt_id = $1) AS lines`,
			[draft.receipt.id],
		);
		expect( deleted.rows[0] ).toEqual( { receipts: 0, lines: 0 } );
	} );

	it( "makes posted receipt documents and lines immutable for runtime and administrator", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Receipt immutable" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				receivedAt: new Date().toISOString(),
				lines: [
					{
						stockItemId: item.id,
						packCount: "1",
						amountPerPack: "1",
						unitCode: "kg",
						pricePerPack: "0",
					},
				],
			} ),
		);
		await runAs( seed.staff, ( { actor, transaction } ) =>
			postReceipt( transaction, actor, {
				shopId: seed.shopOneId,
				receiptId: draft.receipt.id,
				commandId: randomUUID(),
				idempotencyKey: `receipt:${randomUUID()}`,
			} ),
		);
		const line = await migrationPool.query<{ id: string }>(
			"SELECT id FROM stock_receipt_lines WHERE receipt_id = $1",
			[draft.receipt.id],
		);
		await expect(
			runAs( seed.staff, ( { transaction } ) =>
				transaction.query( "UPDATE stock_receipts SET notes = 'changed' WHERE id = $1", [
					draft.receipt.id,
				] ),
			),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "DELETE FROM stock_receipt_lines WHERE id = $1", [line.rows[0].id] ),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "DELETE FROM stock_receipts WHERE id = $1", [draft.receipt.id] ),
		).rejects.toMatchObject( { code: "55000" } );
	} );

	it( "clones independently with explicit opening cost and rejects missing permissions or duplicates", async () => {
		const source = await createItem( seed.managerBoth, seed.shopOneId, "Clone independent" );
		await postOpening( seed.managerBoth, seed.shopOneId, source.id, "10", "20" );
		const cloneInput = {
			sourceShopId: seed.shopOneId,
			sourceStockItemId: source.id,
			destinationShopId: seed.shopTwoId,
			opening: {
				quantity: "5",
				unitCode: "g",
				totalValue: "50",
				costConfirmed: true,
			},
			openingCommand: {
				commandId: randomUUID(),
				idempotencyKey: `clone:${randomUUID()}`,
			},
		} as const;

		await expect(
			runAs( seed.managerSource, ( { actor, transaction } ) =>
				cloneStockItem( transaction, actor, cloneInput ),
			),
		).rejects.toBeInstanceOf( PermissionDeniedError );
		await expect(
			runAs( seed.managerDestination, ( { actor, transaction } ) =>
				cloneStockItem( transaction, actor, cloneInput ),
			),
		).rejects.toBeInstanceOf( PermissionDeniedError );

		const cloned = await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			cloneStockItem( transaction, actor, cloneInput ),
		);
		expect( cloned.suggestedAverageUnitCost ).toBe( "2.000000000000" );
		expect( cloned.opening.inventoryValue ).toBe( "50" );
		expect( await balance( source.id ) ).toEqual( {
			quantity: "10.000000",
			inventory_value: "20.000000",
			average_unit_cost: "2.000000000000",
			version: "1",
		} );
		expect( await balance( cloned.destinationStockItemId ) ).toEqual( {
			quantity: "5.000000",
			inventory_value: "50.000000",
			average_unit_cost: "10.000000000000",
			version: "1",
		} );
		const independence = await migrationPool.query<{
			same_family: boolean;
			destination_receipts: number;
			destination_movements: number;
			source_movements: number;
		}>(
			`SELECT
				(SELECT family_id FROM stock_items WHERE id = $1) =
					(SELECT family_id FROM stock_items WHERE id = $2) AS same_family,
				(SELECT count(*)::int FROM stock_receipt_lines WHERE stock_item_id = $2) AS destination_receipts,
				(SELECT count(*)::int FROM inventory_movements WHERE stock_item_id = $2) AS destination_movements,
				(SELECT count(*)::int FROM inventory_movements WHERE stock_item_id = $1) AS source_movements`,
			[source.id, cloned.destinationStockItemId],
		);
		expect( independence.rows[0] ).toEqual( {
			same_family: true,
			destination_receipts: 0,
			destination_movements: 1,
			source_movements: 1,
		} );
		await expect(
			adminPool.query( "UPDATE stock_item_clones SET opening_quantity = 6 WHERE id = $1", [
				cloned.cloneId,
			] ),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			runAs( seed.managerBoth, ( { actor, transaction } ) =>
				cloneStockItem( transaction, actor, {
					...cloneInput,
					openingCommand: {
						commandId: randomUUID(),
						idempotencyKey: `clone:${randomUUID()}`,
					},
				} ),
			),
		).rejects.toMatchObject( {
			name: DestinationFamilyExistsError.name,
			existingStockItemId: cloned.destinationStockItemId,
		} );
	} );

	it( "records zero opening without accepting the source cost suggestion", async () => {
		const source = await createItem( seed.owner, seed.shopOneId, "Clone zero" );
		await postOpening( seed.owner, seed.shopOneId, source.id, "4", "12" );
		const cloned = await runAs( seed.owner, ( { actor, transaction } ) =>
			cloneStockItem( transaction, actor, {
				sourceShopId: seed.shopOneId,
				sourceStockItemId: source.id,
				destinationShopId: seed.shopThreeId,
				opening: { quantity: "0", unitCode: "kg" },
			} ),
		);
		const provenance = await migrationPool.query<{
			suggested_average_unit_cost: string;
			opening_base_quantity: string;
			opening_inventory_value: string | null;
			opening_cost_confirmed: boolean;
			inventory_transaction_id: string | null;
		}>(
			`SELECT suggested_average_unit_cost::text, opening_base_quantity::text,
				opening_inventory_value::text, opening_cost_confirmed, inventory_transaction_id
			 FROM stock_item_clones WHERE id = $1`,
			[cloned.cloneId],
		);
		expect( provenance.rows[0] ).toEqual( {
			suggested_average_unit_cost: "3.000000000000",
			opening_base_quantity: "0.000000",
			opening_inventory_value: null,
			opening_cost_confirmed: false,
			inventory_transaction_id: null,
		} );
		expect( await balance( cloned.destinationStockItemId ) ).toBeUndefined();
	} );

	it( "rolls back destination and provenance when clone opening posting fails", async () => {
		const source = await createItem( seed.managerBoth, seed.shopOneId, "Clone rollback" );
		const collisionItem = await createItem( seed.managerBoth, seed.shopTwoId, "Clone collision" );
		const collisionKey = `clone-collision:${randomUUID()}`;
		await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			postInventory( transaction, actor, {
				commandId: randomUUID(),
				idempotencyKey: collisionKey,
				shopId: seed.shopTwoId,
				sourceType: "opening",
				sourceId: randomUUID(),
				effectiveAt: new Date().toISOString(),
				lines: [{ stockItemId: collisionItem.id, quantityDelta: "1", inventoryValueDelta: "1" }],
			} ),
		);
		await expect(
			runAs( seed.managerBoth, ( { actor, transaction } ) =>
				cloneStockItem( transaction, actor, {
					sourceShopId: seed.shopOneId,
					sourceStockItemId: source.id,
					destinationShopId: seed.shopTwoId,
					opening: {
						quantity: "1",
						unitCode: "kg",
						totalValue: "5",
						costConfirmed: true,
					},
					openingCommand: { commandId: randomUUID(), idempotencyKey: collisionKey },
				} ),
			),
		).rejects.toBeInstanceOf( IdempotencyConflictError );
		const rollback = await migrationPool.query<{ item_count: number; clone_count: number }>(
			`SELECT
				(SELECT count(*)::int FROM stock_items
				 WHERE shop_id = $1 AND family_id = (SELECT family_id FROM stock_items WHERE id = $2)) AS item_count,
				(SELECT count(*)::int FROM stock_item_clones WHERE source_stock_item_id = $2) AS clone_count`,
			[seed.shopTwoId, source.id],
		);
		expect( rollback.rows[0] ).toEqual( { item_count: 0, clone_count: 0 } );
	} );

	it( "requires every active item in a full stocktake and excludes archived items", async () => {
		const shop = await migrationPool.query<{ id: string }>(
			"INSERT INTO shops (organization_id, name) VALUES ($1, $2) RETURNING id",
			[seed.organizationId, `Full stocktake ${randomUUID()}`],
		);
		const shopId = shop.rows[0].id;
		const first = await createItem( seed.owner, shopId, "Full active one" );
		const second = await createItem( seed.owner, shopId, "Full active two" );
		const archived = await createItem( seed.owner, shopId, "Full archived" );
		await runAs( seed.owner, ( { actor, transaction } ) =>
			archiveStockItem( transaction, actor, shopId, archived.id ),
		);
		const before = await migrationPool.query<{ drafts: number; audits: number }>(
			`SELECT
				(SELECT count(*)::int FROM stocktakes WHERE shop_id = $1) AS drafts,
				(SELECT count(*)::int FROM audit_events
				 WHERE event_type = 'stocktake.created' AND metadata ->> 'shopId' = $1::text) AS audits`,
			[shopId],
		);
		await expect(
			runAs( seed.owner, ( { actor, transaction } ) =>
				createStocktakeDraft( transaction, actor, {
					shopId,
					type: "full",
					countedAt: new Date().toISOString(),
					lines: [{ stockItemId: first.id, countedQuantity: "0", countedUnitCode: "g" }],
				} ),
			),
		).rejects.toBeInstanceOf( StocktakeDraftError );
		await expect(
			runAs( seed.owner, ( { actor, transaction } ) =>
				createStocktakeDraft( transaction, actor, {
					shopId,
					type: "full",
					countedAt: new Date().toISOString(),
					lines: [
						{ stockItemId: first.id, countedQuantity: "0", countedUnitCode: "g" },
						{ stockItemId: first.id, countedQuantity: "0", countedUnitCode: "g" },
					],
				} ),
			),
		).rejects.toBeInstanceOf( StocktakeDraftError );
		const afterRejected = await migrationPool.query<{ drafts: number; audits: number }>(
			`SELECT
				(SELECT count(*)::int FROM stocktakes WHERE shop_id = $1) AS drafts,
				(SELECT count(*)::int FROM audit_events
				 WHERE event_type = 'stocktake.created' AND metadata ->> 'shopId' = $1::text) AS audits`,
			[shopId],
		);
		expect( afterRejected.rows[0] ).toEqual( before.rows[0] );

		const complete = await runAs( seed.owner, ( { actor, transaction } ) =>
			createStocktakeDraft( transaction, actor, {
				shopId,
				type: "full",
				countedAt: new Date().toISOString(),
				lines: [
					{ stockItemId: first.id, countedQuantity: "0", countedUnitCode: "g" },
					{ stockItemId: second.id, countedQuantity: "0", countedUnitCode: "g" },
				],
			} ),
		);
		expect( complete.lines.map( ( line ) => line.stockItemId ).sort() ).toEqual(
			[first.id, second.id].sort(),
		);
	} );

	it( "lets staff count while only manager finalizes positive, negative, and zero variance", async () => {
		const positive = await createItem( seed.managerBoth, seed.shopOneId, "Stocktake positive" );
		const negative = await createItem( seed.managerBoth, seed.shopOneId, "Stocktake negative" );
		const zero = await createItem( seed.managerBoth, seed.shopOneId, "Stocktake zero" );
		await postOpening( seed.staff, seed.shopOneId, positive.id, "10", "20" );
		await postOpening( seed.staff, seed.shopOneId, negative.id, "10", "30" );
		await postOpening( seed.staff, seed.shopOneId, zero.id, "5", "5" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createStocktakeDraft( transaction, actor, {
				shopId: seed.shopOneId,
				type: "cycle",
				reason: "Cycle count",
				countedAt: "2026-08-12T04:00:00.000Z",
				lines: [
					{ stockItemId: positive.id, countedQuantity: "11", countedUnitCode: "g" },
					{ stockItemId: negative.id, countedQuantity: "7", countedUnitCode: "g" },
					{ stockItemId: zero.id, countedQuantity: "5", countedUnitCode: "g" },
				],
			} ),
		);
		await runAs( seed.staff, ( { actor, transaction } ) =>
			updateStocktakeCount( transaction, actor, {
				shopId: seed.shopOneId,
				stocktakeId: draft.stocktake.id,
				line: { stockItemId: positive.id, countedQuantity: "12", countedUnitCode: "g" },
			} ),
		);
		const command = {
			shopId: seed.shopOneId,
			stocktakeId: draft.stocktake.id,
			commandId: randomUUID(),
			idempotencyKey: `stocktake:${randomUUID()}`,
			finalizedAt: "2026-08-12T04:05:00.000Z",
		};
		await expect(
			runAs( seed.staff, ( { actor, transaction } ) => finalizeStocktake( transaction, actor, command ) ),
		).rejects.toBeInstanceOf( PermissionDeniedError );
		const first = await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			finalizeStocktake( transaction, actor, command ),
		);
		const retry = await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			finalizeStocktake( transaction, actor, command ),
		);
		expect( retry ).toEqual( first );
		await expect(
			runAs( seed.managerBoth, ( { actor, transaction } ) =>
				finalizeStocktake( transaction, actor, { ...command, commandId: randomUUID() } ),
			),
		).rejects.toBeInstanceOf( StocktakeFinalizationConflictError );
		expect( await balance( positive.id ) ).toEqual( {
			quantity: "12.000000",
			inventory_value: "24.000000",
			average_unit_cost: "2.000000000000",
			version: "2",
		} );
		expect( await balance( negative.id ) ).toEqual( {
			quantity: "7.000000",
			inventory_value: "21.000000",
			average_unit_cost: "3.000000000000",
			version: "2",
		} );
		expect( await balance( zero.id ) ).toEqual( {
			quantity: "5.000000",
			inventory_value: "5.000000",
			average_unit_cost: "1.000000000000",
			version: "1",
		} );
		const facts = await migrationPool.query<{ line_count: number; movement_count: number }>(
			`SELECT
				(SELECT count(*)::int FROM stocktake_lines WHERE stocktake_id = $1) AS line_count,
				(SELECT count(*)::int FROM inventory_movements WHERE transaction_id = $2) AS movement_count`,
			[draft.stocktake.id, first.posting.transactionId],
		);
		expect( facts.rows[0] ).toEqual( { line_count: 3, movement_count: 2 } );
		await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			assertBalanceProjectionMatchesReplay( transaction, actor, seed.shopOneId ),
		);
	} );

	it( "finalizes an all-zero stocktake with an idempotent zero-movement transaction", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Stocktake all zero" );
		await postOpening( seed.staff, seed.shopOneId, item.id, "4", "8" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createStocktakeDraft( transaction, actor, {
				shopId: seed.shopOneId,
				type: "cycle",
				countedAt: new Date().toISOString(),
				lines: [{ stockItemId: item.id, countedQuantity: "4", countedUnitCode: "g" }],
			} ),
		);
		const command = {
			shopId: seed.shopOneId,
			stocktakeId: draft.stocktake.id,
			commandId: randomUUID(),
			idempotencyKey: `stocktake-zero:${randomUUID()}`,
		};
		const finalized = await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			finalizeStocktake( transaction, actor, command ),
		);
		const retry = await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			finalizeStocktake( transaction, actor, command ),
		);
		expect( retry ).toEqual( finalized );
		const facts = await migrationPool.query<{
			transaction_count: number;
			movement_count: number;
			idempotency_status: string;
		}>(
			`SELECT
				(SELECT count(*)::int FROM inventory_transactions WHERE id = $1) AS transaction_count,
				(SELECT count(*)::int FROM inventory_movements WHERE transaction_id = $1) AS movement_count,
				(SELECT status::text FROM idempotency_records WHERE transaction_id = $1) AS idempotency_status`,
			[finalized.posting.transactionId],
		);
		expect( facts.rows[0] ).toEqual( {
			transaction_count: 1,
			movement_count: 0,
			idempotency_status: "completed",
		} );
		expect( ( await balance( item.id ) ).version ).toBe( "1" );
	} );

	it( "rejects the complete stale stocktake after an overlapping receipt commits", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Stocktake stale" );
		await postOpening( seed.staff, seed.shopOneId, item.id, "10", "20" );
		const stocktake = await runAs( seed.staff, ( { actor, transaction } ) =>
			createStocktakeDraft( transaction, actor, {
				shopId: seed.shopOneId,
				type: "cycle",
				countedAt: new Date().toISOString(),
				lines: [{ stockItemId: item.id, countedQuantity: "10", countedUnitCode: "g" }],
			} ),
		);
		const receipt = await runAs( seed.staff, ( { actor, transaction } ) =>
			createReceiptDraft( transaction, actor, {
				shopId: seed.shopOneId,
				receivedAt: new Date().toISOString(),
				lines: [
					{
						stockItemId: item.id,
						packCount: "1",
						amountPerPack: "1",
						unitCode: "g",
						pricePerPack: "2",
					},
				],
			} ),
		);
		let receiptReadyResolve!: () => void;
		let finalizeStartedResolve!: () => void;
		const receiptReady = new Promise<void>( ( resolve ) => {
			receiptReadyResolve = resolve;
		} );
		const finalizeStarted = new Promise<void>( ( resolve ) => {
			finalizeStartedResolve = resolve;
		} );
		const receiptPromise = runAs( seed.staff, async ( { actor, transaction } ) => {
			const result = await postReceipt( transaction, actor, {
				shopId: seed.shopOneId,
				receiptId: receipt.receipt.id,
				commandId: randomUUID(),
				idempotencyKey: `receipt-stale:${randomUUID()}`,
			} );
			receiptReadyResolve();
			await finalizeStarted;
			await new Promise( ( resolve ) => setTimeout( resolve, 50 ) );

			return result;
		} );
		await receiptReady;
		const staleCommandId = randomUUID();
		const finalizePromise = runAs( seed.managerBoth, ( { actor, transaction } ) => {
			finalizeStartedResolve();

			return finalizeStocktake( transaction, actor, {
				shopId: seed.shopOneId,
				stocktakeId: stocktake.stocktake.id,
				commandId: staleCommandId,
				idempotencyKey: `stocktake-stale:${randomUUID()}`,
			} );
		} );
		const [receiptResult, finalizationResult] = await Promise.allSettled( [
			receiptPromise,
			finalizePromise,
		] );
		expect( receiptResult.status ).toBe( "fulfilled" );
		expect( finalizationResult.status ).toBe( "rejected" );

		if ( finalizationResult.status === "rejected" ) {
			expect( finalizationResult.reason ).toBeInstanceOf( StaleStocktakeError );
		}

		const state = await migrationPool.query<{
			stocktake_state: string;
			idempotency_count: number;
			transaction_count: number;
			movement_count: number;
			audit_count: number;
		}>(
			`SELECT
				(SELECT state::text FROM stocktakes WHERE id = $1) AS stocktake_state,
				(SELECT count(*)::int FROM idempotency_records WHERE command_id = $2) AS idempotency_count,
				(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $2) AS transaction_count,
				(SELECT count(*)::int FROM inventory_movements WHERE command_id = $2) AS movement_count,
				(SELECT count(*)::int FROM audit_events WHERE metadata ->> 'commandId' = $2::text) AS audit_count`,
			[stocktake.stocktake.id, staleCommandId],
		);
		expect( state.rows[0] ).toEqual( {
			stocktake_state: "draft",
			idempotency_count: 0,
			transaction_count: 0,
			movement_count: 0,
			audit_count: 0,
		} );
	} );

	it( "makes finalized stocktakes immutable for runtime and administrator", async () => {
		const item = await createItem( seed.managerBoth, seed.shopOneId, "Stocktake immutable" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createStocktakeDraft( transaction, actor, {
				shopId: seed.shopOneId,
				type: "cycle",
				countedAt: new Date().toISOString(),
				lines: [
					{
						stockItemId: item.id,
						countedQuantity: "1",
						countedUnitCode: "g",
						explicitInventoryValue: "1",
						valuationConfirmed: true,
					},
				],
			} ),
		);
		await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			finalizeStocktake( transaction, actor, {
				shopId: seed.shopOneId,
				stocktakeId: draft.stocktake.id,
				commandId: randomUUID(),
				idempotencyKey: `stocktake:${randomUUID()}`,
			} ),
		);
		const line = await migrationPool.query<{ id: string }>(
			"SELECT id FROM stocktake_lines WHERE stocktake_id = $1",
			[draft.stocktake.id],
		);
		await expect(
			runAs( seed.staff, ( { transaction } ) =>
				transaction.query( "UPDATE stocktake_lines SET counted_quantity = 2 WHERE id = $1", [
					line.rows[0].id,
				] ),
			),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "DELETE FROM stocktakes WHERE id = $1", [draft.stocktake.id] ),
		).rejects.toMatchObject( { code: "55000" } );
	} );

	it( "moves exact current material value into actual yield and keeps posted batches immutable", async () => {
		const firstInput = await createItem( seed.managerBoth, seed.shopOneId, "Production first" );
		const secondInput = await createItem( seed.managerBoth, seed.shopOneId, "Production second" );
		const output = await createItem( seed.managerBoth, seed.shopOneId, "Production output" );
		await postOpening( seed.staff, seed.shopOneId, firstInput.id, "1000", "10" );
		await postOpening( seed.staff, seed.shopOneId, secondInput.id, "500", "10" );
		await postOpening( seed.staff, seed.shopOneId, output.id, "100", "4" );

		const created = await runAs( seed.staff, ( { actor, transaction } ) =>
			createProductionBatchDraft( transaction, actor, {
				shopId: seed.shopOneId,
				producedAt: "2026-08-23T02:30:00.000Z",
				notes: "Morning batch",
				output: { stockItemId: output.id, quantity: "0.5", unitCode: "kg" },
				inputs: [
					{ stockItemId: firstInput.id, quantity: "0.15", unitCode: "kg" },
					{ stockItemId: secondInput.id, quantity: "0.1", unitCode: "kg" },
				],
			} ),
		);
		await runAs( seed.staff, ( { actor, transaction } ) =>
			updateProductionBatchDraft( transaction, actor, {
				shopId: seed.shopOneId,
				productionBatchId: created.batch.id,
				producedAt: "2026-08-23T02:30:00.000Z",
				notes: "Actual morning batch",
				output: { stockItemId: output.id, quantity: "0.5", unitCode: "kg" },
				inputs: [
					{ stockItemId: firstInput.id, quantity: "0.2", unitCode: "kg" },
					{ stockItemId: secondInput.id, quantity: "0.1", unitCode: "kg" },
				],
			} ),
		);
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			getProductionBatch( transaction, actor, seed.shopOneId, created.batch.id ),
		);
		expect( draft.estimate ).toMatchObject( { status: "ready", inventoryValue: "4" } );
		expect( draft.inputs.map( ( line ) => line.base_quantity ).sort() ).toEqual( [
			"100.000000",
			"200.000000",
		] );

		const command = {
			shopId: seed.shopOneId,
			productionBatchId: created.batch.id,
			commandId: randomUUID(),
			idempotencyKey: `production:${randomUUID()}`,
		};
		const [firstPosting, retry] = await Promise.all( [
			runAs( seed.staff, ( { actor, transaction } ) =>
				postProductionBatch( transaction, actor, command ),
			),
			runAs( seed.staff, ( { actor, transaction } ) =>
				postProductionBatch( transaction, actor, command ),
			),
		] );
		expect( retry.posting.transactionId ).toBe( firstPosting.posting.transactionId );
		await expect(
			runAs( seed.staff, ( { actor, transaction } ) =>
				postProductionBatch( transaction, actor, { ...command, commandId: randomUUID() } ),
			),
		).rejects.toBeInstanceOf( ProductionBatchPostingConflictError );

		expect( await balance( firstInput.id ) ).toMatchObject( {
			quantity: "800.000000",
			inventory_value: "8.000000",
		} );
		expect( await balance( secondInput.id ) ).toMatchObject( {
			quantity: "400.000000",
			inventory_value: "8.000000",
		} );
		expect( await balance( output.id ) ).toMatchObject( {
			quantity: "600.000000",
			inventory_value: "8.000000",
			average_unit_cost: "0.013333333333",
		} );
		const movements = await migrationPool.query<{
			quantity_delta: string;
			inventory_value_delta: string;
		}>(
			`SELECT quantity_delta::text, inventory_value_delta::text
			 FROM inventory_movements WHERE transaction_id = $1
			 ORDER BY inventory_movements.quantity_delta`,
			[firstPosting.posting.transactionId],
		);
		expect( movements.rows ).toEqual( [
			{ quantity_delta: "-200.000000", inventory_value_delta: "-2.000000" },
			{ quantity_delta: "-100.000000", inventory_value_delta: "-2.000000" },
			{ quantity_delta: "500.000000", inventory_value_delta: "4.000000" },
		] );
		await expect(
			runAs( seed.staff, ( { transaction } ) =>
				transaction.query( "UPDATE production_batches SET notes = 'changed' WHERE id = $1", [
					created.batch.id,
				] ),
			),
		).rejects.toMatchObject( { code: "55000" } );
		await expect(
			adminPool.query( "DELETE FROM production_batches WHERE id = $1", [created.batch.id] ),
		).rejects.toMatchObject( { code: "55000" } );
	} );

	it( "rolls back insufficient and unknown-cost production atomically", async () => {
		const knownInput = await createItem( seed.managerBoth, seed.shopOneId, "Production insufficient" );
		const unknownInput = await createItem( seed.managerBoth, seed.shopOneId, "Production unknown" );
		const output = await createItem( seed.managerBoth, seed.shopOneId, "Production rollback output" );
		await postOpening( seed.staff, seed.shopOneId, knownInput.id, "5", "5" );
		await runAs( seed.staff, ( { actor, transaction } ) =>
			postInventory( transaction, actor, {
				commandId: randomUUID(),
				idempotencyKey: `unknown-opening:${randomUUID()}`,
				shopId: seed.shopOneId,
				sourceType: "opening",
				sourceId: randomUUID(),
				effectiveAt: new Date().toISOString(),
				lines: [{ stockItemId: unknownInput.id, quantityDelta: "5", inventoryValueDelta: null }],
			} ),
		);

		for ( const [inputId, quantity, expectedCode] of [
			[knownInput.id, "6", "negative_inventory"],
			[unknownInput.id, "1", "unknown_inventory_cost"],
		] as const ) {
			const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
				createProductionBatchDraft( transaction, actor, {
					shopId: seed.shopOneId,
					producedAt: new Date().toISOString(),
					output: { stockItemId: output.id, quantity: "1", unitCode: "g" },
					inputs: [{ stockItemId: inputId, quantity, unitCode: "g" }],
				} ),
			);
			const commandId = randomUUID();

			await expect(
				runAs( seed.staff, ( { actor, transaction } ) =>
					postProductionBatch( transaction, actor, {
						shopId: seed.shopOneId,
						productionBatchId: draft.batch.id,
						commandId,
						idempotencyKey: `production-rollback:${randomUUID()}`,
					} ),
				),
			).rejects.toMatchObject( { code: expectedCode } );
			const state = await migrationPool.query<{
				state: string;
				transaction_count: number;
				idempotency_count: number;
			}>(
				`SELECT pb.state::text,
					(SELECT count(*)::int FROM inventory_transactions WHERE command_id = $2) AS transaction_count,
					(SELECT count(*)::int FROM idempotency_records WHERE command_id = $2) AS idempotency_count
				 FROM production_batches pb WHERE pb.id = $1`,
				[draft.batch.id, commandId],
			);
			expect( state.rows[0] ).toEqual( {
				state: "draft",
				transaction_count: 0,
				idempotency_count: 0,
			} );
		}
	} );

	it( "isolates production drafts by shop and permits draft deletion", async () => {
		const input = await createItem( seed.managerBoth, seed.shopOneId, "Production delete input" );
		const output = await createItem( seed.managerBoth, seed.shopOneId, "Production delete output" );
		const draft = await runAs( seed.staff, ( { actor, transaction } ) =>
			createProductionBatchDraft( transaction, actor, {
				shopId: seed.shopOneId,
				producedAt: new Date().toISOString(),
				output: { stockItemId: output.id, quantity: "1", unitCode: "g" },
				inputs: [{ stockItemId: input.id, quantity: "1", unitCode: "g" }],
			} ),
		);
		await runAs( seed.staff, ( { actor, transaction } ) =>
			updateProductionBatchDraft( transaction, actor, {
				shopId: seed.shopOneId,
				productionBatchId: draft.batch.id,
				producedAt: new Date().toISOString(),
				output: { stockItemId: input.id, quantity: "1", unitCode: "g" },
				inputs: [{ stockItemId: output.id, quantity: "1", unitCode: "g" }],
			} ),
		);
		const updated = await runAs( seed.staff, ( { actor, transaction } ) =>
			getProductionBatch( transaction, actor, seed.shopOneId, draft.batch.id ),
		);
		expect( updated.batch.output_stock_item_id ).toBe( input.id );
		const list = await runAs( seed.staff, ( { actor, transaction } ) =>
			listProductionBatches( transaction, actor, seed.shopOneId ),
		);
		expect( list.rows.some( ( batch ) => batch.id === draft.batch.id ) ).toBe( true );
		const isolated = await runAs( seed.managerSource, ( { transaction } ) =>
			transaction.query( "SELECT id FROM production_batches WHERE shop_id = $1", [seed.shopTwoId] ),
		);
		expect( isolated.rowCount ).toBe( 0 );
		await runAs( seed.staff, ( { actor, transaction } ) =>
			deleteProductionBatchDraft( transaction, actor, seed.shopOneId, draft.batch.id ),
		);
		const deleted = await migrationPool.query(
			"SELECT id FROM production_batches WHERE id = $1",
			[draft.batch.id],
		);
		expect( deleted.rowCount ).toBe( 0 );
	} );

	it( "rejects archived and cross-shop production items", async () => {
		const output = await createItem( seed.managerBoth, seed.shopOneId, "Production valid output" );
		const archived = await createItem( seed.managerBoth, seed.shopOneId, "Production archived" );
		const otherShop = await createItem( seed.managerBoth, seed.shopTwoId, "Production other shop" );
		await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			archiveStockItem( transaction, actor, seed.shopOneId, archived.id ),
		);

		for ( const stockItemId of [archived.id, otherShop.id] ) {
			await expect(
				runAs( seed.staff, ( { actor, transaction } ) =>
					createProductionBatchDraft( transaction, actor, {
						shopId: seed.shopOneId,
						producedAt: new Date().toISOString(),
						output: { stockItemId: output.id, quantity: "1", unitCode: "g" },
						inputs: [{ stockItemId, quantity: "1", unitCode: "g" }],
					} ),
				),
			).rejects.toBeInstanceOf( ProductionBatchDraftError );
		}
	} );

	it( "derives active out, low, and ok status with RLS isolation", async () => {
		const out = await createItem( seed.managerBoth, seed.shopOneId, "Status out", "10" );
		const low = await createItem( seed.managerBoth, seed.shopOneId, "Status low", "10" );
		const ok = await createItem( seed.managerBoth, seed.shopOneId, "Status ok", "10" );
		const archived = await createItem( seed.managerBoth, seed.shopOneId, "Status archived", "10" );
		await postOpening( seed.staff, seed.shopOneId, low.id, "5", "5" );
		await postOpening( seed.staff, seed.shopOneId, ok.id, "20", "20" );
		await runAs( seed.managerBoth, ( { actor, transaction } ) =>
			archiveStockItem( transaction, actor, seed.shopOneId, archived.id ),
		);
		const status = await runAs( seed.staff, ( { actor, transaction } ) =>
			listStockStatus( transaction, actor, seed.shopOneId ),
		);
		const selected = new Map(
			status.rows
				.filter( ( row ) => [out.id, low.id, ok.id].includes( row.stock_item_id ) )
				.map( ( row ) => [row.stock_item_id, row.status] as const ),
		);
		expect( selected ).toEqual(
			new Map( [
				[out.id, "out"],
				[low.id, "low"],
				[ok.id, "ok"],
			] ),
		);
		expect( status.rows.some( ( row ) => row.stock_item_id === archived.id ) ).toBe( false );
		const isolation = await runAs( seed.managerSource, async ( { transaction } ) => {
			const otherShop = await transaction.query(
				"SELECT stock_item_id FROM stock_item_status WHERE shop_id = $1",
				[seed.shopTwoId],
			);
			const otherOrganization = await transaction.query(
				"SELECT stock_item_id FROM stock_item_status WHERE organization_id = $1",
				[seed.otherOrganizationId],
			);

			return { otherShop: otherShop.rowCount, otherOrganization: otherOrganization.rowCount };
		} );
		expect( isolation ).toEqual( { otherShop: 0, otherOrganization: 0 } );
	} );
} );

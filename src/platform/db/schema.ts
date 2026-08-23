import { sql } from "drizzle-orm";
import {
	bigint,
	boolean,
	check,
	foreignKey,
	index,
	integer,
	jsonb,
	numeric,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

export const appRole = pgEnum( "app_role", ["owner", "manager", "staff"] );
export const inventoryDimension = pgEnum( "inventory_dimension", ["mass", "volume", "count"] );
export const idempotencyStatus = pgEnum( "idempotency_status", ["claimed", "completed"] );
export const productionBatchState = pgEnum( "production_batch_state", ["draft", "posted"] );
export const receiptState = pgEnum( "receipt_state", ["draft", "posted"] );
export const stocktakeState = pgEnum( "stocktake_state", ["draft", "finalized"] );
export const stocktakeType = pgEnum( "stocktake_type", ["cycle", "full"] );

export const organizations = pgTable( "organizations", {
	id: uuid( "id" ).primaryKey().defaultRandom(),
	name: text( "name" ).notNull(),
	createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
} );

export const appUsers = pgTable(
	"app_users",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		externalSubject: text( "external_subject" ).notNull(),
		email: text( "email" ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		uniqueIndex( "app_users_external_subject_unique" ).on( table.externalSubject ),
		index( "app_users_email_index" ).on( table.email ),
		check( "app_users_email_normalized", sql`${table.email} = lower(${table.email})` ),
	],
);

export const memberships = pgTable(
	"memberships",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" )
			.notNull()
			.references( () => organizations.id, { onDelete: "cascade" } ),
		userId: uuid( "user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "cascade" } ),
		role: appRole( "role" ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		uniqueIndex( "memberships_organization_user_unique" ).on( table.organizationId, table.userId ),
		uniqueIndex( "memberships_organization_id_id_unique" ).on( table.organizationId, table.id ),
		index( "memberships_user_index" ).on( table.userId ),
	],
);

export const shops = pgTable(
	"shops",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" )
			.notNull()
			.references( () => organizations.id, { onDelete: "cascade" } ),
		name: text( "name" ).notNull(),
		timeZone: text( "time_zone" ).notNull().default( "Asia/Kuala_Lumpur" ),
		archivedAt: timestamp( "archived_at", { withTimezone: true, precision: 3 } ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		uniqueIndex( "shops_organization_id_id_unique" ).on( table.organizationId, table.id ),
		index( "shops_organization_index" ).on( table.organizationId ),
		check( "shops_name_not_blank", sql`length(btrim(${table.name})) > 0` ),
	],
);

export const units = pgTable(
	"units",
	{
		code: text( "code" ).primaryKey(),
		dimension: inventoryDimension( "dimension" ).notNull(),
		toBaseFactor: numeric( "to_base_factor", { precision: 24, scale: 12, mode: "string" } ).notNull(),
		isCanonical: boolean( "is_canonical" ).notNull().default( false ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		uniqueIndex( "units_code_dimension_unique" ).on( table.code, table.dimension ),
		check( "units_code_not_blank", sql`length(btrim(${table.code})) > 0` ),
		check( "units_factor_positive", sql`${table.toBaseFactor} > 0` ),
		check(
			"units_canonical_contract",
			sql`(
				${table.isCanonical}
				AND (
					(${table.dimension} = 'mass' AND ${table.code} = 'g' AND ${table.toBaseFactor} = 1)
					OR (${table.dimension} = 'volume' AND ${table.code} = 'ml' AND ${table.toBaseFactor} = 1)
					OR (${table.dimension} = 'count' AND ${table.code} = 'each' AND ${table.toBaseFactor} = 1)
				)
			) OR NOT ${table.isCanonical}`,
		),
	],
);

export const stockItemFamilies = pgTable(
	"stock_item_families",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" )
			.notNull()
			.references( () => organizations.id, { onDelete: "restrict" } ),
		dimension: inventoryDimension( "dimension" ).notNull(),
		baseUnitCode: text( "base_unit_code" ).notNull(),
		createdByUserId: uuid( "created_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.baseUnitCode, table.dimension],
			foreignColumns: [units.code, units.dimension],
			name: "stock_item_families_base_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stock_item_families_organization_id_id_unique" ).on( table.organizationId, table.id ),
		uniqueIndex( "stock_item_families_identity_unique" ).on(
			table.organizationId,
			table.id,
			table.dimension,
			table.baseUnitCode,
		),
		check(
			"stock_item_families_canonical_base_unit",
			sql`(
				(${table.dimension} = 'mass' AND ${table.baseUnitCode} = 'g')
				OR (${table.dimension} = 'volume' AND ${table.baseUnitCode} = 'ml')
				OR (${table.dimension} = 'count' AND ${table.baseUnitCode} = 'each')
			)`,
		),
	],
);

export const stockItems = pgTable(
	"stock_items",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		familyId: uuid( "family_id" ).notNull(),
		name: text( "name" ).notNull(),
		sku: text( "sku" ),
		description: text( "description" ),
		dimension: inventoryDimension( "dimension" ).notNull(),
		baseUnitCode: text( "base_unit_code" ).notNull(),
		preferredDisplayUnitCode: text( "preferred_display_unit_code" ).notNull(),
		lowStockThreshold: numeric( "low_stock_threshold", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ),
		archivedAt: timestamp( "archived_at", { withTimezone: true, precision: 3 } ),
		createdByUserId: uuid( "created_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "stock_items_shop_organization_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.organizationId, table.familyId, table.dimension, table.baseUnitCode],
			foreignColumns: [
				stockItemFamilies.organizationId,
				stockItemFamilies.id,
				stockItemFamilies.dimension,
				stockItemFamilies.baseUnitCode,
			],
			name: "stock_items_family_identity_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.preferredDisplayUnitCode, table.dimension],
			foreignColumns: [units.code, units.dimension],
			name: "stock_items_display_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stock_items_organization_shop_id_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
		),
		uniqueIndex( "stock_items_workflow_identity_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
			table.familyId,
			table.dimension,
		),
		uniqueIndex( "stock_items_dimension_identity_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
			table.dimension,
		),
		uniqueIndex( "stock_items_shop_family_unique" ).on( table.shopId, table.familyId ),
		uniqueIndex( "stock_items_active_shop_name_unique" )
			.on( table.shopId, sql`lower(btrim(${table.name}))` )
			.where( sql`${table.archivedAt} is null` ),
		uniqueIndex( "stock_items_active_shop_sku_unique" )
			.on( table.shopId, sql`lower(btrim(${table.sku}))` )
			.where( sql`${table.archivedAt} is null and ${table.sku} is not null` ),
		index( "stock_items_organization_shop_index" ).on( table.organizationId, table.shopId ),
		check( "stock_items_name_not_blank", sql`length(btrim(${table.name})) > 0` ),
		check(
			"stock_items_sku_not_blank",
			sql`${table.sku} is null or length(btrim(${table.sku})) > 0`,
		),
		check(
			"stock_items_low_threshold_nonnegative",
			sql`${table.lowStockThreshold} is null or ${table.lowStockThreshold} >= 0`,
		),
	],
);

export const shopAssignments = pgTable(
	"shop_assignments",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		membershipId: uuid( "membership_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.membershipId],
			foreignColumns: [memberships.organizationId, memberships.id],
			name: "shop_assignments_membership_organization_fk",
		} ).onDelete( "cascade" ),
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "shop_assignments_shop_organization_fk",
		} ).onDelete( "cascade" ),
		uniqueIndex( "shop_assignments_membership_shop_unique" ).on( table.membershipId, table.shopId ),
		index( "shop_assignments_shop_index" ).on( table.shopId ),
	],
);

export const invitations = pgTable(
	"invitations",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" )
			.notNull()
			.references( () => organizations.id, { onDelete: "cascade" } ),
		invitedEmail: text( "invited_email" ).notNull(),
		role: appRole( "role" ).notNull(),
		tokenHash: text( "token_hash" ).notNull(),
		expiresAt: timestamp( "expires_at", { withTimezone: true, precision: 3 } ).notNull(),
		acceptedAt: timestamp( "accepted_at", { withTimezone: true, precision: 3 } ),
		acceptedByUserId: uuid( "accepted_by_user_id" ).references( () => appUsers.id, {
			onDelete: "restrict",
		} ),
		createdByUserId: uuid( "created_by_user_id" ).references( () => appUsers.id, {
			onDelete: "restrict",
		} ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		uniqueIndex( "invitations_token_hash_unique" ).on( table.tokenHash ),
		uniqueIndex( "invitations_organization_id_id_unique" ).on( table.organizationId, table.id ),
		index( "invitations_organization_email_index" ).on( table.organizationId, table.invitedEmail ),
		check(
			"invitations_email_normalized",
			sql`${table.invitedEmail} = lower(${table.invitedEmail})`,
		),
		check( "invitations_token_hash_length", sql`length(${table.tokenHash}) = 64` ),
		check( "invitations_expiry_after_creation", sql`${table.expiresAt} > ${table.createdAt}` ),
		check(
			"invitations_acceptance_complete",
			sql`(${table.acceptedAt} is null and ${table.acceptedByUserId} is null) or (${table.acceptedAt} is not null and ${table.acceptedByUserId} is not null)`,
		),
	],
);

export const invitationShopAssignments = pgTable(
	"invitation_shop_assignments",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		invitationId: uuid( "invitation_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.invitationId],
			foreignColumns: [invitations.organizationId, invitations.id],
			name: "invitation_shop_assignments_invitation_organization_fk",
		} ).onDelete( "cascade" ),
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "invitation_shop_assignments_shop_organization_fk",
		} ).onDelete( "cascade" ),
		uniqueIndex( "invitation_shop_assignments_invitation_shop_unique" ).on(
			table.invitationId,
			table.shopId,
		),
	],
);

export const auditEvents = pgTable(
	"audit_events",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" )
			.notNull()
			.references( () => organizations.id, { onDelete: "restrict" } ),
		actorUserId: uuid( "actor_user_id" ).references( () => appUsers.id, {
			onDelete: "restrict",
		} ),
		eventType: text( "event_type" ).notNull(),
		entityType: text( "entity_type" ).notNull(),
		entityId: uuid( "entity_id" ).notNull(),
		metadata: jsonb( "metadata" ).$type<Record<string, unknown>>().notNull().default( {} ),
		occurredAt: timestamp( "occurred_at", { withTimezone: true, precision: 3 } )
			.notNull()
			.defaultNow(),
	},
	( table ) => [
		index( "audit_events_organization_occurred_index" ).on( table.organizationId, table.occurredAt ),
		check( "audit_events_event_type_not_blank", sql`length(btrim(${table.eventType})) > 0` ),
	],
);

export const inventoryTransactions = pgTable(
	"inventory_transactions",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		commandId: uuid( "command_id" ).notNull(),
		idempotencyKey: text( "idempotency_key" ).notNull(),
		sourceType: text( "source_type" ).notNull(),
		sourceId: text( "source_id" ).notNull(),
		actorUserId: uuid( "actor_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		effectiveAt: timestamp( "effective_at", { withTimezone: true, precision: 3 } ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "inventory_transactions_shop_organization_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "inventory_transactions_organization_id_id_unique" ).on(
			table.organizationId,
			table.id,
		),
		uniqueIndex( "inventory_transactions_organization_shop_id_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
		),
		uniqueIndex( "inventory_transactions_organization_command_unique" ).on(
			table.organizationId,
			table.commandId,
		),
		uniqueIndex( "inventory_transactions_organization_idempotency_unique" ).on(
			table.organizationId,
			table.idempotencyKey,
		),
		uniqueIndex( "inventory_transactions_movement_identity_unique" ).on(
			table.id,
			table.organizationId,
			table.shopId,
			table.commandId,
			table.sourceType,
			table.sourceId,
			table.actorUserId,
			table.effectiveAt,
		),
		uniqueIndex( "inventory_transactions_idempotency_identity_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
			table.commandId,
			table.idempotencyKey,
		),
		index( "inventory_transactions_shop_created_index" ).on(
			table.organizationId,
			table.shopId,
			table.createdAt,
		),
		check(
			"inventory_transactions_idempotency_key_not_blank",
			sql`length(btrim(${table.idempotencyKey})) > 0`,
		),
		check(
			"inventory_transactions_source_type_not_blank",
			sql`length(btrim(${table.sourceType})) > 0`,
		),
		check( "inventory_transactions_source_id_not_blank", sql`length(btrim(${table.sourceId})) > 0` ),
	],
);

export const inventoryMovements = pgTable(
	"inventory_movements",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		transactionId: uuid( "transaction_id" ).notNull(),
		commandId: uuid( "command_id" ).notNull(),
		sourceType: text( "source_type" ).notNull(),
		sourceId: text( "source_id" ).notNull(),
		sequence: integer( "sequence" ).notNull(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		stockItemId: uuid( "stock_item_id" ).notNull(),
		quantityDelta: numeric( "quantity_delta", { precision: 24, scale: 6, mode: "string" } ).notNull(),
		inventoryValueDelta: numeric( "inventory_value_delta", {
			precision: 20,
			scale: 6,
			mode: "string",
		} ),
		unitCostSnapshot: numeric( "unit_cost_snapshot", {
			precision: 24,
			scale: 12,
			mode: "string",
		} ),
		actorUserId: uuid( "actor_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		effectiveAt: timestamp( "effective_at", { withTimezone: true, precision: 3 } ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [
				table.transactionId,
				table.organizationId,
				table.shopId,
				table.commandId,
				table.sourceType,
				table.sourceId,
				table.actorUserId,
				table.effectiveAt,
			],
			foreignColumns: [
				inventoryTransactions.id,
				inventoryTransactions.organizationId,
				inventoryTransactions.shopId,
				inventoryTransactions.commandId,
				inventoryTransactions.sourceType,
				inventoryTransactions.sourceId,
				inventoryTransactions.actorUserId,
				inventoryTransactions.effectiveAt,
			],
			name: "inventory_movements_transaction_identity_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.stockItemId],
			foreignColumns: [stockItems.organizationId, stockItems.shopId, stockItems.id],
			name: "inventory_movements_stock_item_identity_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "inventory_movements_transaction_sequence_unique" ).on(
			table.transactionId,
			table.sequence,
		),
		index( "inventory_movements_item_created_index" ).on(
			table.organizationId,
			table.shopId,
			table.stockItemId,
			table.createdAt,
		),
		check( "inventory_movements_sequence_nonnegative", sql`${table.sequence} >= 0` ),
		check( "inventory_movements_quantity_nonzero", sql`${table.quantityDelta} <> 0` ),
		check(
			"inventory_movements_valuation_contract",
			sql`(
				${table.quantityDelta} > 0
				and (
					(${table.inventoryValueDelta} is null and ${table.unitCostSnapshot} is null)
					or (
						${table.inventoryValueDelta} is not null
						and ${table.inventoryValueDelta} >= 0
						and ${table.unitCostSnapshot} is not null
						and ${table.unitCostSnapshot} >= 0
					)
				)
			) or (
				${table.quantityDelta} < 0
				and ${table.inventoryValueDelta} is not null
				and ${table.inventoryValueDelta} <= 0
				and ${table.unitCostSnapshot} is not null
				and ${table.unitCostSnapshot} >= 0
			)`,
		),
	],
);

export const inventoryBalances = pgTable(
	"inventory_balances",
	{
		stockItemId: uuid( "stock_item_id" ).primaryKey(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		quantity: numeric( "quantity", { precision: 24, scale: 6, mode: "string" } )
			.notNull()
			.default( "0" ),
		inventoryValue: numeric( "inventory_value", { precision: 20, scale: 6, mode: "string" } ).default(
			"0",
		),
		averageUnitCost: numeric( "average_unit_cost", {
			precision: 24,
			scale: 12,
			mode: "string",
		} ),
		version: bigint( "version", { mode: "number" } ).notNull().default( 0 ),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.stockItemId],
			foreignColumns: [stockItems.organizationId, stockItems.shopId, stockItems.id],
			name: "inventory_balances_stock_item_identity_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "inventory_balances_organization_shop_item_unique" ).on(
			table.organizationId,
			table.shopId,
			table.stockItemId,
		),
		index( "inventory_balances_shop_index" ).on( table.organizationId, table.shopId ),
		check( "inventory_balances_version_nonnegative", sql`${table.version} >= 0` ),
		check( "inventory_balances_quantity_nonnegative", sql`${table.quantity} >= 0` ),
		check(
			"inventory_balances_inventory_value_nonnegative",
			sql`${table.inventoryValue} is null or ${table.inventoryValue} >= 0`,
		),
		check(
			"inventory_balances_average_unit_cost_nonnegative",
			sql`${table.averageUnitCost} is null or ${table.averageUnitCost} >= 0`,
		),
		check(
			"inventory_balances_known_cost_complete",
			sql`(
				${table.quantity} = 0
				and ${table.inventoryValue} = 0
				and ${table.averageUnitCost} is null
			) or (
				${table.quantity} > 0
				and (
					(${table.inventoryValue} is null and ${table.averageUnitCost} is null)
					or (${table.inventoryValue} is not null and ${table.averageUnitCost} is not null)
				)
			)`,
		),
	],
);

export const idempotencyRecords = pgTable(
	"idempotency_records",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		idempotencyKey: text( "idempotency_key" ).notNull(),
		commandId: uuid( "command_id" ).notNull(),
		requestFingerprint: text( "request_fingerprint" ).notNull(),
		status: idempotencyStatus( "status" ).notNull().default( "claimed" ),
		transactionId: uuid( "transaction_id" ),
		result: jsonb( "result" ).$type<Record<string, unknown>>(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "idempotency_records_shop_organization_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [
				table.organizationId,
				table.shopId,
				table.transactionId,
				table.commandId,
				table.idempotencyKey,
			],
			foreignColumns: [
				inventoryTransactions.organizationId,
				inventoryTransactions.shopId,
				inventoryTransactions.id,
				inventoryTransactions.commandId,
				inventoryTransactions.idempotencyKey,
			],
			name: "idempotency_records_transaction_identity_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "idempotency_records_organization_key_unique" ).on(
			table.organizationId,
			table.idempotencyKey,
		),
		uniqueIndex( "idempotency_records_organization_command_unique" ).on(
			table.organizationId,
			table.commandId,
		),
		index( "idempotency_records_shop_created_index" ).on(
			table.organizationId,
			table.shopId,
			table.createdAt,
		),
		check( "idempotency_records_key_not_blank", sql`length(btrim(${table.idempotencyKey})) > 0` ),
		check( "idempotency_records_fingerprint_length", sql`length(${table.requestFingerprint}) = 64` ),
		check(
			"idempotency_records_completion_contract",
			sql`(
				${table.status} = 'claimed' and ${table.transactionId} is null and ${table.result} is null
			) or (
				${table.status} = 'completed' and ${table.transactionId} is not null and ${table.result} is not null
			)`,
		),
	],
);

export const stockReceipts = pgTable(
	"stock_receipts",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		state: receiptState( "state" ).notNull().default( "draft" ),
		supplier: text( "supplier" ),
		reference: text( "reference" ),
		notes: text( "notes" ),
		receivedAt: timestamp( "received_at", { withTimezone: true, precision: 3 } ).notNull(),
		createdByUserId: uuid( "created_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		postedByUserId: uuid( "posted_by_user_id" ).references( () => appUsers.id, {
			onDelete: "restrict",
		} ),
		postedAt: timestamp( "posted_at", { withTimezone: true, precision: 3 } ),
		postingCommandId: uuid( "posting_command_id" ),
		postingIdempotencyKey: text( "posting_idempotency_key" ),
		inventoryTransactionId: uuid( "inventory_transaction_id" ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "stock_receipts_shop_organization_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [
				table.organizationId,
				table.shopId,
				table.inventoryTransactionId,
				table.postingCommandId,
				table.postingIdempotencyKey,
			],
			foreignColumns: [
				inventoryTransactions.organizationId,
				inventoryTransactions.shopId,
				inventoryTransactions.id,
				inventoryTransactions.commandId,
				inventoryTransactions.idempotencyKey,
			],
			name: "stock_receipts_inventory_transaction_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stock_receipts_organization_shop_id_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
		),
		index( "stock_receipts_shop_received_index" ).on(
			table.organizationId,
			table.shopId,
			table.receivedAt,
		),
		check(
			"stock_receipts_state_contract",
			sql`(
				${table.state} = 'draft'
				and ${table.postedByUserId} is null
				and ${table.postedAt} is null
				and ${table.postingCommandId} is null
				and ${table.postingIdempotencyKey} is null
				and ${table.inventoryTransactionId} is null
			) or (
				${table.state} = 'posted'
				and ${table.postedByUserId} is not null
				and ${table.postedAt} is not null
				and ${table.postingCommandId} is not null
				and ${table.postingIdempotencyKey} is not null
				and ${table.inventoryTransactionId} is not null
			)`,
		),
		check(
			"stock_receipts_supplier_not_blank",
			sql`${table.supplier} is null or length(btrim(${table.supplier})) > 0`,
		),
		check(
			"stock_receipts_reference_not_blank",
			sql`${table.reference} is null or length(btrim(${table.reference})) > 0`,
		),
	],
);

export const stockReceiptLines = pgTable(
	"stock_receipt_lines",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		receiptId: uuid( "receipt_id" ).notNull(),
		stockItemId: uuid( "stock_item_id" ).notNull(),
		dimension: inventoryDimension( "dimension" ).notNull(),
		packCount: numeric( "pack_count", { precision: 24, scale: 6, mode: "string" } ).notNull(),
		amountPerPack: numeric( "amount_per_pack", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		unitCode: text( "unit_code" ).notNull(),
		pricePerPack: numeric( "price_per_pack", { precision: 20, scale: 6, mode: "string" } ).notNull(),
		normalizedBaseQuantity: numeric( "normalized_base_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		totalValue: numeric( "total_value", { precision: 20, scale: 6, mode: "string" } ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.receiptId],
			foreignColumns: [stockReceipts.organizationId, stockReceipts.shopId, stockReceipts.id],
			name: "stock_receipt_lines_receipt_identity_fk",
		} ).onDelete( "cascade" ),
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.stockItemId, table.dimension],
			foreignColumns: [
				stockItems.organizationId,
				stockItems.shopId,
				stockItems.id,
				stockItems.dimension,
			],
			name: "stock_receipt_lines_item_dimension_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.unitCode, table.dimension],
			foreignColumns: [units.code, units.dimension],
			name: "stock_receipt_lines_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stock_receipt_lines_receipt_item_unique" ).on( table.receiptId, table.stockItemId ),
		index( "stock_receipt_lines_shop_item_index" ).on(
			table.organizationId,
			table.shopId,
			table.stockItemId,
		),
		check( "stock_receipt_lines_pack_count_positive", sql`${table.packCount} > 0` ),
		check( "stock_receipt_lines_amount_positive", sql`${table.amountPerPack} > 0` ),
		check( "stock_receipt_lines_price_nonnegative", sql`${table.pricePerPack} >= 0` ),
		check( "stock_receipt_lines_base_quantity_positive", sql`${table.normalizedBaseQuantity} > 0` ),
		check( "stock_receipt_lines_total_value_nonnegative", sql`${table.totalValue} >= 0` ),
	],
);

export const stockItemClones = pgTable(
	"stock_item_clones",
	{
		id: uuid( "id" ).primaryKey(),
		organizationId: uuid( "organization_id" ).notNull(),
		sourceShopId: uuid( "source_shop_id" ).notNull(),
		sourceStockItemId: uuid( "source_stock_item_id" ).notNull(),
		destinationShopId: uuid( "destination_shop_id" ).notNull(),
		destinationStockItemId: uuid( "destination_stock_item_id" ).notNull(),
		familyId: uuid( "family_id" ).notNull(),
		dimension: inventoryDimension( "dimension" ).notNull(),
		suggestedAverageUnitCost: numeric( "suggested_average_unit_cost", {
			precision: 24,
			scale: 12,
			mode: "string",
		} ),
		openingQuantity: numeric( "opening_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} )
			.notNull()
			.default( "0" ),
		openingUnitCode: text( "opening_unit_code" ).notNull(),
		openingBaseQuantity: numeric( "opening_base_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} )
			.notNull()
			.default( "0" ),
		openingInventoryValue: numeric( "opening_inventory_value", {
			precision: 20,
			scale: 6,
			mode: "string",
		} ),
		openingUnitCostSnapshot: numeric( "opening_unit_cost_snapshot", {
			precision: 24,
			scale: 12,
			mode: "string",
		} ),
		openingCostConfirmed: boolean( "opening_cost_confirmed" ).notNull().default( false ),
		inventoryTransactionId: uuid( "inventory_transaction_id" ),
		createdByUserId: uuid( "created_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [
				table.organizationId,
				table.sourceShopId,
				table.sourceStockItemId,
				table.familyId,
				table.dimension,
			],
			foreignColumns: [
				stockItems.organizationId,
				stockItems.shopId,
				stockItems.id,
				stockItems.familyId,
				stockItems.dimension,
			],
			name: "stock_item_clones_source_identity_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [
				table.organizationId,
				table.destinationShopId,
				table.destinationStockItemId,
				table.familyId,
				table.dimension,
			],
			foreignColumns: [
				stockItems.organizationId,
				stockItems.shopId,
				stockItems.id,
				stockItems.familyId,
				stockItems.dimension,
			],
			name: "stock_item_clones_destination_identity_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.openingUnitCode, table.dimension],
			foreignColumns: [units.code, units.dimension],
			name: "stock_item_clones_opening_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.organizationId, table.destinationShopId, table.inventoryTransactionId],
			foreignColumns: [
				inventoryTransactions.organizationId,
				inventoryTransactions.shopId,
				inventoryTransactions.id,
			],
			name: "stock_item_clones_inventory_transaction_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stock_item_clones_destination_unique" ).on(
			table.organizationId,
			table.destinationStockItemId,
		),
		index( "stock_item_clones_family_index" ).on( table.organizationId, table.familyId ),
		check(
			"stock_item_clones_distinct_shops",
			sql`${table.sourceShopId} <> ${table.destinationShopId}`,
		),
		check(
			"stock_item_clones_suggested_cost_nonnegative",
			sql`${table.suggestedAverageUnitCost} is null or ${table.suggestedAverageUnitCost} >= 0`,
		),
		check(
			"stock_item_clones_opening_contract",
			sql`(
				${table.openingQuantity} = 0
				and ${table.openingBaseQuantity} = 0
				and ${table.openingInventoryValue} is null
				and ${table.openingUnitCostSnapshot} is null
				and not ${table.openingCostConfirmed}
				and ${table.inventoryTransactionId} is null
			) or (
				${table.openingQuantity} > 0
				and ${table.openingBaseQuantity} > 0
				and ${table.openingInventoryValue} is not null
				and ${table.openingInventoryValue} >= 0
				and ${table.openingUnitCostSnapshot} is not null
				and ${table.openingUnitCostSnapshot} >= 0
				and ${table.openingCostConfirmed}
				and ${table.inventoryTransactionId} is not null
			)`,
		),
	],
);

export const stocktakes = pgTable(
	"stocktakes",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		type: stocktakeType( "type" ).notNull(),
		state: stocktakeState( "state" ).notNull().default( "draft" ),
		reason: text( "reason" ),
		countedAt: timestamp( "counted_at", { withTimezone: true, precision: 3 } ).notNull(),
		createdByUserId: uuid( "created_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		finalizedByUserId: uuid( "finalized_by_user_id" ).references( () => appUsers.id, {
			onDelete: "restrict",
		} ),
		finalizedAt: timestamp( "finalized_at", { withTimezone: true, precision: 3 } ),
		postingCommandId: uuid( "posting_command_id" ),
		postingIdempotencyKey: text( "posting_idempotency_key" ),
		inventoryTransactionId: uuid( "inventory_transaction_id" ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "stocktakes_shop_organization_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [
				table.organizationId,
				table.shopId,
				table.inventoryTransactionId,
				table.postingCommandId,
				table.postingIdempotencyKey,
			],
			foreignColumns: [
				inventoryTransactions.organizationId,
				inventoryTransactions.shopId,
				inventoryTransactions.id,
				inventoryTransactions.commandId,
				inventoryTransactions.idempotencyKey,
			],
			name: "stocktakes_inventory_transaction_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stocktakes_organization_shop_id_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
		),
		index( "stocktakes_shop_counted_index" ).on( table.organizationId, table.shopId, table.countedAt ),
		check(
			"stocktakes_state_contract",
			sql`(
				${table.state} = 'draft'
				and ${table.finalizedByUserId} is null
				and ${table.finalizedAt} is null
				and ${table.postingCommandId} is null
				and ${table.postingIdempotencyKey} is null
				and ${table.inventoryTransactionId} is null
			) or (
				${table.state} = 'finalized'
				and ${table.finalizedByUserId} is not null
				and ${table.finalizedAt} is not null
				and ${table.postingCommandId} is not null
				and ${table.postingIdempotencyKey} is not null
				and ${table.inventoryTransactionId} is not null
			)`,
		),
		check(
			"stocktakes_reason_not_blank",
			sql`${table.reason} is null or length(btrim(${table.reason})) > 0`,
		),
	],
);

export const stocktakeLines = pgTable(
	"stocktake_lines",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		stocktakeId: uuid( "stocktake_id" ).notNull(),
		stockItemId: uuid( "stock_item_id" ).notNull(),
		dimension: inventoryDimension( "dimension" ).notNull(),
		expectedBaseQuantity: numeric( "expected_base_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		expectedBalanceVersion: bigint( "expected_balance_version", { mode: "number" } ).notNull(),
		countedQuantity: numeric( "counted_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		countedUnitCode: text( "counted_unit_code" ).notNull(),
		countedBaseQuantity: numeric( "counted_base_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		variance: numeric( "variance", { precision: 24, scale: 6, mode: "string" } ).notNull(),
		explicitInventoryValue: numeric( "explicit_inventory_value", {
			precision: 20,
			scale: 6,
			mode: "string",
		} ),
		valuationConfirmed: boolean( "valuation_confirmed" ).notNull().default( false ),
		countedByUserId: uuid( "counted_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		countedAt: timestamp( "counted_at", { withTimezone: true, precision: 3 } ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.stocktakeId],
			foreignColumns: [stocktakes.organizationId, stocktakes.shopId, stocktakes.id],
			name: "stocktake_lines_stocktake_identity_fk",
		} ).onDelete( "cascade" ),
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.stockItemId, table.dimension],
			foreignColumns: [
				stockItems.organizationId,
				stockItems.shopId,
				stockItems.id,
				stockItems.dimension,
			],
			name: "stocktake_lines_item_dimension_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.countedUnitCode, table.dimension],
			foreignColumns: [units.code, units.dimension],
			name: "stocktake_lines_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "stocktake_lines_stocktake_item_unique" ).on( table.stocktakeId, table.stockItemId ),
		index( "stocktake_lines_shop_item_index" ).on(
			table.organizationId,
			table.shopId,
			table.stockItemId,
		),
		check( "stocktake_lines_expected_nonnegative", sql`${table.expectedBaseQuantity} >= 0` ),
		check( "stocktake_lines_version_nonnegative", sql`${table.expectedBalanceVersion} >= 0` ),
		check( "stocktake_lines_count_nonnegative", sql`${table.countedQuantity} >= 0` ),
		check( "stocktake_lines_base_count_nonnegative", sql`${table.countedBaseQuantity} >= 0` ),
		check(
			"stocktake_lines_variance_exact",
			sql`${table.variance} = ${table.countedBaseQuantity} - ${table.expectedBaseQuantity}`,
		),
		check(
			"stocktake_lines_explicit_value_contract",
			sql`(
				${table.variance} > 0
				and (
					(${table.explicitInventoryValue} is null and not ${table.valuationConfirmed})
					or (
						${table.explicitInventoryValue} is not null
						and ${table.explicitInventoryValue} >= 0
						and ${table.valuationConfirmed}
					)
				)
			) or (
				${table.variance} <= 0
				and ${table.explicitInventoryValue} is null
				and not ${table.valuationConfirmed}
			)`,
		),
	],
);

export const productionBatches = pgTable(
	"production_batches",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		state: productionBatchState( "state" ).notNull().default( "draft" ),
		outputStockItemId: uuid( "output_stock_item_id" ).notNull(),
		outputDimension: inventoryDimension( "output_dimension" ).notNull(),
		outputQuantity: numeric( "output_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		outputUnitCode: text( "output_unit_code" ).notNull(),
		outputBaseQuantity: numeric( "output_base_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		notes: text( "notes" ),
		producedAt: timestamp( "produced_at", { withTimezone: true, precision: 3 } ).notNull(),
		createdByUserId: uuid( "created_by_user_id" )
			.notNull()
			.references( () => appUsers.id, { onDelete: "restrict" } ),
		postedByUserId: uuid( "posted_by_user_id" ).references( () => appUsers.id, {
			onDelete: "restrict",
		} ),
		postedAt: timestamp( "posted_at", { withTimezone: true, precision: 3 } ),
		postingCommandId: uuid( "posting_command_id" ),
		postingIdempotencyKey: text( "posting_idempotency_key" ),
		inventoryTransactionId: uuid( "inventory_transaction_id" ),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId],
			foreignColumns: [shops.organizationId, shops.id],
			name: "production_batches_shop_organization_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [
				table.organizationId,
				table.shopId,
				table.outputStockItemId,
				table.outputDimension,
			],
			foreignColumns: [
				stockItems.organizationId,
				stockItems.shopId,
				stockItems.id,
				stockItems.dimension,
			],
			name: "production_batches_output_item_dimension_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.outputUnitCode, table.outputDimension],
			foreignColumns: [units.code, units.dimension],
			name: "production_batches_output_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [
				table.organizationId,
				table.shopId,
				table.inventoryTransactionId,
				table.postingCommandId,
				table.postingIdempotencyKey,
			],
			foreignColumns: [
				inventoryTransactions.organizationId,
				inventoryTransactions.shopId,
				inventoryTransactions.id,
				inventoryTransactions.commandId,
				inventoryTransactions.idempotencyKey,
			],
			name: "production_batches_inventory_transaction_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "production_batches_organization_shop_id_unique" ).on(
			table.organizationId,
			table.shopId,
			table.id,
		),
		index( "production_batches_shop_produced_index" ).on(
			table.organizationId,
			table.shopId,
			table.producedAt,
		),
		check( "production_batches_output_quantity_positive", sql`${table.outputQuantity} > 0` ),
		check(
			"production_batches_output_base_quantity_positive",
			sql`${table.outputBaseQuantity} > 0`,
		),
		check(
			"production_batches_notes_not_blank",
			sql`${table.notes} is null or length(btrim(${table.notes})) > 0`,
		),
		check(
			"production_batches_state_contract",
			sql`(
				${table.state} = 'draft'
				and ${table.postedByUserId} is null
				and ${table.postedAt} is null
				and ${table.postingCommandId} is null
				and ${table.postingIdempotencyKey} is null
				and ${table.inventoryTransactionId} is null
			) or (
				${table.state} = 'posted'
				and ${table.postedByUserId} is not null
				and ${table.postedAt} is not null
				and ${table.postingCommandId} is not null
				and ${table.postingIdempotencyKey} is not null
				and ${table.inventoryTransactionId} is not null
			)`,
		),
	],
);

export const productionBatchInputs = pgTable(
	"production_batch_inputs",
	{
		id: uuid( "id" ).primaryKey().defaultRandom(),
		organizationId: uuid( "organization_id" ).notNull(),
		shopId: uuid( "shop_id" ).notNull(),
		productionBatchId: uuid( "production_batch_id" ).notNull(),
		stockItemId: uuid( "stock_item_id" ).notNull(),
		dimension: inventoryDimension( "dimension" ).notNull(),
		quantity: numeric( "quantity", { precision: 24, scale: 6, mode: "string" } ).notNull(),
		unitCode: text( "unit_code" ).notNull(),
		baseQuantity: numeric( "base_quantity", {
			precision: 24,
			scale: 6,
			mode: "string",
		} ).notNull(),
		createdAt: timestamp( "created_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
		updatedAt: timestamp( "updated_at", { withTimezone: true, precision: 3 } ).notNull().defaultNow(),
	},
	( table ) => [
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.productionBatchId],
			foreignColumns: [
				productionBatches.organizationId,
				productionBatches.shopId,
				productionBatches.id,
			],
			name: "production_batch_inputs_batch_identity_fk",
		} ).onDelete( "cascade" ),
		foreignKey( {
			columns: [table.organizationId, table.shopId, table.stockItemId, table.dimension],
			foreignColumns: [
				stockItems.organizationId,
				stockItems.shopId,
				stockItems.id,
				stockItems.dimension,
			],
			name: "production_batch_inputs_item_dimension_fk",
		} ).onDelete( "restrict" ),
		foreignKey( {
			columns: [table.unitCode, table.dimension],
			foreignColumns: [units.code, units.dimension],
			name: "production_batch_inputs_unit_dimension_fk",
		} ).onDelete( "restrict" ),
		uniqueIndex( "production_batch_inputs_batch_item_unique" ).on(
			table.productionBatchId,
			table.stockItemId,
		),
		index( "production_batch_inputs_shop_item_index" ).on(
			table.organizationId,
			table.shopId,
			table.stockItemId,
		),
		check( "production_batch_inputs_quantity_positive", sql`${table.quantity} > 0` ),
		check( "production_batch_inputs_base_quantity_positive", sql`${table.baseQuantity} > 0` ),
	],
);

export type AppRole = ( typeof appRole.enumValues )[number];
export type InventoryDimension = ( typeof inventoryDimension.enumValues )[number];

CREATE TYPE "public"."idempotency_status" AS ENUM('claimed', 'completed');--> statement-breakpoint
CREATE TYPE "public"."inventory_dimension" AS ENUM('mass', 'volume', 'count');--> statement-breakpoint
CREATE TABLE "idempotency_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"command_id" uuid NOT NULL,
	"request_fingerprint" text NOT NULL,
	"status" "idempotency_status" DEFAULT 'claimed' NOT NULL,
	"transaction_id" uuid,
	"result" jsonb,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_records_key_not_blank" CHECK (length(btrim("idempotency_records"."idempotency_key")) > 0),
	CONSTRAINT "idempotency_records_fingerprint_length" CHECK (length("idempotency_records"."request_fingerprint") = 64),
	CONSTRAINT "idempotency_records_completion_contract" CHECK ((
				"idempotency_records"."status" = 'claimed' and "idempotency_records"."transaction_id" is null and "idempotency_records"."result" is null
			) or (
				"idempotency_records"."status" = 'completed' and "idempotency_records"."transaction_id" is not null and "idempotency_records"."result" is not null
			))
);
--> statement-breakpoint
CREATE TABLE "inventory_balances" (
	"stock_item_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"quantity" numeric(24, 6) DEFAULT '0' NOT NULL,
	"inventory_value" numeric(20, 6) DEFAULT '0',
	"average_unit_cost" numeric(24, 12),
	"version" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_balances_version_nonnegative" CHECK ("inventory_balances"."version" >= 0),
	CONSTRAINT "inventory_balances_quantity_nonnegative" CHECK ("inventory_balances"."quantity" >= 0),
	CONSTRAINT "inventory_balances_inventory_value_nonnegative" CHECK ("inventory_balances"."inventory_value" is null or "inventory_balances"."inventory_value" >= 0),
	CONSTRAINT "inventory_balances_average_unit_cost_nonnegative" CHECK ("inventory_balances"."average_unit_cost" is null or "inventory_balances"."average_unit_cost" >= 0),
	CONSTRAINT "inventory_balances_known_cost_complete" CHECK ((
				"inventory_balances"."quantity" = 0
				and "inventory_balances"."inventory_value" = 0
				and "inventory_balances"."average_unit_cost" is null
			) or (
				"inventory_balances"."quantity" > 0
				and (
					("inventory_balances"."inventory_value" is null and "inventory_balances"."average_unit_cost" is null)
					or ("inventory_balances"."inventory_value" is not null and "inventory_balances"."average_unit_cost" is not null)
				)
			))
);
--> statement-breakpoint
CREATE TABLE "inventory_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"sequence" integer NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"quantity_delta" numeric(24, 6) NOT NULL,
	"inventory_value_delta" numeric(20, 6),
	"unit_cost_snapshot" numeric(24, 12),
	"actor_user_id" uuid NOT NULL,
	"effective_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_movements_sequence_nonnegative" CHECK ("inventory_movements"."sequence" >= 0),
	CONSTRAINT "inventory_movements_quantity_nonzero" CHECK ("inventory_movements"."quantity_delta" <> 0),
	CONSTRAINT "inventory_movements_valuation_contract" CHECK ((
				"inventory_movements"."quantity_delta" > 0
				and (
					("inventory_movements"."inventory_value_delta" is null and "inventory_movements"."unit_cost_snapshot" is null)
					or (
						"inventory_movements"."inventory_value_delta" is not null
						and "inventory_movements"."inventory_value_delta" >= 0
						and "inventory_movements"."unit_cost_snapshot" is not null
						and "inventory_movements"."unit_cost_snapshot" >= 0
					)
				)
			) or (
				"inventory_movements"."quantity_delta" < 0
				and "inventory_movements"."inventory_value_delta" is not null
				and "inventory_movements"."inventory_value_delta" <= 0
				and "inventory_movements"."unit_cost_snapshot" is not null
				and "inventory_movements"."unit_cost_snapshot" >= 0
			))
);
--> statement-breakpoint
CREATE TABLE "inventory_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"command_id" uuid NOT NULL,
	"idempotency_key" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"effective_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_transactions_idempotency_key_not_blank" CHECK (length(btrim("inventory_transactions"."idempotency_key")) > 0),
	CONSTRAINT "inventory_transactions_source_type_not_blank" CHECK (length(btrim("inventory_transactions"."source_type")) > 0),
	CONSTRAINT "inventory_transactions_source_id_not_blank" CHECK (length(btrim("inventory_transactions"."source_id")) > 0)
);
--> statement-breakpoint
CREATE TABLE "stock_item_families" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"dimension" "inventory_dimension" NOT NULL,
	"base_unit_code" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_item_families_canonical_base_unit" CHECK ((
				("stock_item_families"."dimension" = 'mass' AND "stock_item_families"."base_unit_code" = 'g')
				OR ("stock_item_families"."dimension" = 'volume' AND "stock_item_families"."base_unit_code" = 'ml')
				OR ("stock_item_families"."dimension" = 'count' AND "stock_item_families"."base_unit_code" = 'each')
			))
);
--> statement-breakpoint
CREATE TABLE "stock_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sku" text,
	"description" text,
	"dimension" "inventory_dimension" NOT NULL,
	"base_unit_code" text NOT NULL,
	"preferred_display_unit_code" text NOT NULL,
	"low_stock_threshold" numeric(24, 6),
	"archived_at" timestamp (3) with time zone,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_items_name_not_blank" CHECK (length(btrim("stock_items"."name")) > 0),
	CONSTRAINT "stock_items_sku_not_blank" CHECK ("stock_items"."sku" is null or length(btrim("stock_items"."sku")) > 0),
	CONSTRAINT "stock_items_low_threshold_nonnegative" CHECK ("stock_items"."low_stock_threshold" is null or "stock_items"."low_stock_threshold" >= 0)
);
--> statement-breakpoint
CREATE TABLE "units" (
	"code" text PRIMARY KEY NOT NULL,
	"dimension" "inventory_dimension" NOT NULL,
	"to_base_factor" numeric(24, 12) NOT NULL,
	"is_canonical" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "units_code_not_blank" CHECK (length(btrim("units"."code")) > 0),
	CONSTRAINT "units_factor_positive" CHECK ("units"."to_base_factor" > 0),
	CONSTRAINT "units_canonical_contract" CHECK ((
				"units"."is_canonical"
				AND (
					("units"."dimension" = 'mass' AND "units"."code" = 'g' AND "units"."to_base_factor" = 1)
					OR ("units"."dimension" = 'volume' AND "units"."code" = 'ml' AND "units"."to_base_factor" = 1)
					OR ("units"."dimension" = 'count' AND "units"."code" = 'each' AND "units"."to_base_factor" = 1)
				)
			) OR NOT "units"."is_canonical")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_transactions_organization_id_id_unique" ON "inventory_transactions" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_transactions_movement_identity_unique" ON "inventory_transactions" USING btree ("id","organization_id","shop_id","command_id","source_type","source_id","actor_user_id","effective_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_transactions_idempotency_identity_unique" ON "inventory_transactions" USING btree ("organization_id","shop_id","id","command_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_item_families_identity_unique" ON "stock_item_families" USING btree ("organization_id","id","dimension","base_unit_code");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_items_organization_shop_id_unique" ON "stock_items" USING btree ("organization_id","shop_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "units_code_dimension_unique" ON "units" USING btree ("code","dimension");--> statement-breakpoint
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_transaction_identity_fk" FOREIGN KEY ("organization_id","shop_id","transaction_id","command_id","idempotency_key") REFERENCES "public"."inventory_transactions"("organization_id","shop_id","id","command_id","idempotency_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_stock_item_identity_fk" FOREIGN KEY ("organization_id","shop_id","stock_item_id") REFERENCES "public"."stock_items"("organization_id","shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_actor_user_id_app_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_transaction_identity_fk" FOREIGN KEY ("transaction_id","organization_id","shop_id","command_id","source_type","source_id","actor_user_id","effective_at") REFERENCES "public"."inventory_transactions"("id","organization_id","shop_id","command_id","source_type","source_id","actor_user_id","effective_at") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_stock_item_identity_fk" FOREIGN KEY ("organization_id","shop_id","stock_item_id") REFERENCES "public"."stock_items"("organization_id","shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_actor_user_id_app_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_families" ADD CONSTRAINT "stock_item_families_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_families" ADD CONSTRAINT "stock_item_families_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_families" ADD CONSTRAINT "stock_item_families_base_unit_dimension_fk" FOREIGN KEY ("base_unit_code","dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_family_identity_fk" FOREIGN KEY ("organization_id","family_id","dimension","base_unit_code") REFERENCES "public"."stock_item_families"("organization_id","id","dimension","base_unit_code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_items" ADD CONSTRAINT "stock_items_display_unit_dimension_fk" FOREIGN KEY ("preferred_display_unit_code","dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_records_organization_key_unique" ON "idempotency_records" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_records_organization_command_unique" ON "idempotency_records" USING btree ("organization_id","command_id");--> statement-breakpoint
CREATE INDEX "idempotency_records_shop_created_index" ON "idempotency_records" USING btree ("organization_id","shop_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_balances_organization_shop_item_unique" ON "inventory_balances" USING btree ("organization_id","shop_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "inventory_balances_shop_index" ON "inventory_balances" USING btree ("organization_id","shop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_movements_transaction_sequence_unique" ON "inventory_movements" USING btree ("transaction_id","sequence");--> statement-breakpoint
CREATE INDEX "inventory_movements_item_created_index" ON "inventory_movements" USING btree ("organization_id","shop_id","stock_item_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_transactions_organization_command_unique" ON "inventory_transactions" USING btree ("organization_id","command_id");--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_transactions_organization_idempotency_unique" ON "inventory_transactions" USING btree ("organization_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "inventory_transactions_shop_created_index" ON "inventory_transactions" USING btree ("organization_id","shop_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_item_families_organization_id_id_unique" ON "stock_item_families" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_items_shop_family_unique" ON "stock_items" USING btree ("shop_id","family_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_items_active_shop_name_unique" ON "stock_items" USING btree ("shop_id",lower(btrim("name"))) WHERE "stock_items"."archived_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_items_active_shop_sku_unique" ON "stock_items" USING btree ("shop_id",lower(btrim("sku"))) WHERE "stock_items"."archived_at" is null and "stock_items"."sku" is not null;--> statement-breakpoint
CREATE INDEX "stock_items_organization_shop_index" ON "stock_items" USING btree ("organization_id","shop_id");--> statement-breakpoint
-- Referenced identity indexes are created before foreign keys above.
--> statement-breakpoint
INSERT INTO units (code, dimension, to_base_factor, is_canonical)
VALUES
	('mg', 'mass', 0.001, false),
	('g', 'mass', 1, true),
	('kg', 'mass', 1000, false),
	('ml', 'volume', 1, true),
	('l', 'volume', 1000, false),
	('each', 'count', 1, true);
--> statement-breakpoint
CREATE FUNCTION app_actor_can_manage_catalog(
	target_organization_id uuid,
	target_shop_id uuid
) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT app_actor_has_shop(target_organization_id, target_shop_id)
	AND app_current_actor_role() IN ('owner'::app_role, 'manager'::app_role)
$$;
--> statement-breakpoint
CREATE FUNCTION app_actor_can_post_inventory(
	target_organization_id uuid,
	target_shop_id uuid
) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT app_actor_has_shop(target_organization_id, target_shop_id)
	AND app_current_actor_role() IN ('owner'::app_role, 'manager'::app_role, 'staff'::app_role)
$$;
--> statement-breakpoint
CREATE FUNCTION app_reject_immutable_inventory_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
	RAISE EXCEPTION USING
		ERRCODE = '55000',
		MESSAGE = format('%I is immutable; post a compensating inventory movement', TG_TABLE_NAME);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_actor_can_manage_catalog(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_actor_can_post_inventory(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_reject_immutable_inventory_mutation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER units_immutable
BEFORE UPDATE OR DELETE ON units
FOR EACH ROW EXECUTE FUNCTION app_reject_immutable_inventory_mutation();
CREATE TRIGGER inventory_transactions_immutable
BEFORE UPDATE OR DELETE ON inventory_transactions
FOR EACH ROW EXECUTE FUNCTION app_reject_immutable_inventory_mutation();
CREATE TRIGGER inventory_movements_immutable
BEFORE UPDATE OR DELETE ON inventory_movements
FOR EACH ROW EXECUTE FUNCTION app_reject_immutable_inventory_mutation();
--> statement-breakpoint
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE units FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_item_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_item_families FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_items FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_movements FORCE ROW LEVEL SECURITY;
ALTER TABLE inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_balances FORCE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_records FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY units_select ON units
FOR SELECT
USING ( true );
--> statement-breakpoint
CREATE POLICY stock_item_families_select ON stock_item_families
FOR SELECT
USING (
	app_is_migration_owner()
	OR organization_id = app_current_actor_organization_id()
);
CREATE POLICY stock_item_families_insert ON stock_item_families
FOR INSERT
WITH CHECK (
	app_is_migration_owner()
	OR (
		organization_id = app_current_actor_organization_id()
		AND EXISTS (
			SELECT 1
			FROM shops
			WHERE shops.organization_id = stock_item_families.organization_id
			AND app_actor_can_manage_catalog(shops.organization_id, shops.id)
		)
	)
);
--> statement-breakpoint
CREATE POLICY stock_items_select ON stock_items
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY stock_items_insert ON stock_items
FOR INSERT
WITH CHECK ( app_actor_can_manage_catalog(organization_id, shop_id) );
CREATE POLICY stock_items_update ON stock_items
FOR UPDATE
USING ( app_actor_can_manage_catalog(organization_id, shop_id) )
WITH CHECK ( app_actor_can_manage_catalog(organization_id, shop_id) );
--> statement-breakpoint
CREATE POLICY inventory_transactions_select ON inventory_transactions
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY inventory_transactions_insert ON inventory_transactions
FOR INSERT
WITH CHECK (
	app_actor_can_post_inventory(organization_id, shop_id)
	AND actor_user_id = app_current_actor_user_id()
);
--> statement-breakpoint
CREATE POLICY inventory_movements_select ON inventory_movements
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY inventory_movements_insert ON inventory_movements
FOR INSERT
WITH CHECK (
	app_actor_can_post_inventory(organization_id, shop_id)
	AND actor_user_id = app_current_actor_user_id()
);
--> statement-breakpoint
CREATE POLICY inventory_balances_select ON inventory_balances
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY inventory_balances_insert ON inventory_balances
FOR INSERT
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
CREATE POLICY inventory_balances_update ON inventory_balances
FOR UPDATE
USING ( app_actor_can_post_inventory(organization_id, shop_id) )
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
--> statement-breakpoint
CREATE POLICY idempotency_records_select ON idempotency_records
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY idempotency_records_insert ON idempotency_records
FOR INSERT
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
CREATE POLICY idempotency_records_update ON idempotency_records
FOR UPDATE
USING ( app_actor_can_post_inventory(organization_id, shop_id) )
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
--> statement-breakpoint
CREATE VIEW inventory_balance_replay
WITH (security_invoker = true)
AS
SELECT
	stock_items.organization_id,
	stock_items.shop_id,
	stock_items.id AS stock_item_id,
	COALESCE(sum(inventory_movements.quantity_delta), 0)::numeric(24, 6) AS quantity,
	CASE
		WHEN COALESCE(sum(inventory_movements.quantity_delta), 0) = 0 THEN 0::numeric(20, 6)
		WHEN bool_or(
			inventory_movements.id IS NOT NULL
			AND inventory_movements.inventory_value_delta IS NULL
		) THEN NULL
		ELSE COALESCE(sum(inventory_movements.inventory_value_delta), 0)::numeric(20, 6)
	END AS inventory_value,
	CASE
		WHEN COALESCE(sum(inventory_movements.quantity_delta), 0) = 0 THEN NULL
		WHEN bool_or(
			inventory_movements.id IS NOT NULL
			AND inventory_movements.inventory_value_delta IS NULL
		) THEN NULL
		ELSE (
			COALESCE(sum(inventory_movements.inventory_value_delta), 0)
			/ sum(inventory_movements.quantity_delta)
		)::numeric(24, 12)
	END AS average_unit_cost,
	count(inventory_movements.id)::bigint AS version
FROM stock_items
LEFT JOIN inventory_movements
	ON inventory_movements.organization_id = stock_items.organization_id
	AND inventory_movements.shop_id = stock_items.shop_id
	AND inventory_movements.stock_item_id = stock_items.id
GROUP BY stock_items.organization_id, stock_items.shop_id, stock_items.id;
--> statement-breakpoint
REVOKE ALL ON units, stock_item_families, stock_items, inventory_transactions, inventory_movements, inventory_balances, idempotency_records FROM PUBLIC;
REVOKE ALL ON inventory_balance_replay FROM PUBLIC;
GRANT USAGE ON TYPE inventory_dimension TO stock_tooling_runtime;
GRANT USAGE ON TYPE idempotency_status TO stock_tooling_runtime;
GRANT SELECT ON units TO stock_tooling_runtime;
GRANT SELECT, INSERT ON stock_item_families TO stock_tooling_runtime;
GRANT SELECT, INSERT ON stock_items TO stock_tooling_runtime;
GRANT UPDATE (
	name,
	sku,
	description,
	preferred_display_unit_code,
	low_stock_threshold,
	archived_at,
	updated_at
) ON stock_items TO stock_tooling_runtime;
GRANT SELECT, INSERT ON inventory_transactions TO stock_tooling_runtime;
GRANT SELECT, INSERT ON inventory_movements TO stock_tooling_runtime;
GRANT SELECT, INSERT ON inventory_balances TO stock_tooling_runtime;
GRANT UPDATE (
	quantity,
	inventory_value,
	average_unit_cost,
	version,
	updated_at
) ON inventory_balances TO stock_tooling_runtime;
GRANT SELECT, INSERT ON idempotency_records TO stock_tooling_runtime;
GRANT UPDATE (
	status,
	transaction_id,
	result,
	updated_at
) ON idempotency_records TO stock_tooling_runtime;
GRANT SELECT ON inventory_balance_replay TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_actor_can_manage_catalog(uuid, uuid) TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_actor_can_post_inventory(uuid, uuid) TO stock_tooling_runtime;

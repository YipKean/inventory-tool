CREATE TYPE "public"."receipt_state" AS ENUM('draft', 'posted');--> statement-breakpoint
CREATE TYPE "public"."stocktake_state" AS ENUM('draft', 'finalized');--> statement-breakpoint
CREATE TYPE "public"."stocktake_type" AS ENUM('cycle', 'full');--> statement-breakpoint
CREATE TABLE "stock_item_clones" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"source_shop_id" uuid NOT NULL,
	"source_stock_item_id" uuid NOT NULL,
	"destination_shop_id" uuid NOT NULL,
	"destination_stock_item_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"dimension" "inventory_dimension" NOT NULL,
	"suggested_average_unit_cost" numeric(24, 12),
	"opening_quantity" numeric(24, 6) DEFAULT '0' NOT NULL,
	"opening_unit_code" text NOT NULL,
	"opening_base_quantity" numeric(24, 6) DEFAULT '0' NOT NULL,
	"opening_inventory_value" numeric(20, 6),
	"opening_unit_cost_snapshot" numeric(24, 12),
	"opening_cost_confirmed" boolean DEFAULT false NOT NULL,
	"inventory_transaction_id" uuid,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_item_clones_distinct_shops" CHECK ("stock_item_clones"."source_shop_id" <> "stock_item_clones"."destination_shop_id"),
	CONSTRAINT "stock_item_clones_suggested_cost_nonnegative" CHECK ("stock_item_clones"."suggested_average_unit_cost" is null or "stock_item_clones"."suggested_average_unit_cost" >= 0),
	CONSTRAINT "stock_item_clones_opening_contract" CHECK ((
				"stock_item_clones"."opening_quantity" = 0
				and "stock_item_clones"."opening_base_quantity" = 0
				and "stock_item_clones"."opening_inventory_value" is null
				and "stock_item_clones"."opening_unit_cost_snapshot" is null
				and not "stock_item_clones"."opening_cost_confirmed"
				and "stock_item_clones"."inventory_transaction_id" is null
			) or (
				"stock_item_clones"."opening_quantity" > 0
				and "stock_item_clones"."opening_base_quantity" > 0
				and "stock_item_clones"."opening_inventory_value" is not null
				and "stock_item_clones"."opening_inventory_value" >= 0
				and "stock_item_clones"."opening_unit_cost_snapshot" is not null
				and "stock_item_clones"."opening_unit_cost_snapshot" >= 0
				and "stock_item_clones"."opening_cost_confirmed"
				and "stock_item_clones"."inventory_transaction_id" is not null
			))
);
--> statement-breakpoint
CREATE TABLE "stock_receipt_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"dimension" "inventory_dimension" NOT NULL,
	"pack_count" numeric(24, 6) NOT NULL,
	"amount_per_pack" numeric(24, 6) NOT NULL,
	"unit_code" text NOT NULL,
	"price_per_pack" numeric(20, 6) NOT NULL,
	"normalized_base_quantity" numeric(24, 6) NOT NULL,
	"total_value" numeric(20, 6) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_receipt_lines_pack_count_positive" CHECK ("stock_receipt_lines"."pack_count" > 0),
	CONSTRAINT "stock_receipt_lines_amount_positive" CHECK ("stock_receipt_lines"."amount_per_pack" > 0),
	CONSTRAINT "stock_receipt_lines_price_nonnegative" CHECK ("stock_receipt_lines"."price_per_pack" >= 0),
	CONSTRAINT "stock_receipt_lines_base_quantity_positive" CHECK ("stock_receipt_lines"."normalized_base_quantity" > 0),
	CONSTRAINT "stock_receipt_lines_total_value_nonnegative" CHECK ("stock_receipt_lines"."total_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"state" "receipt_state" DEFAULT 'draft' NOT NULL,
	"supplier" text,
	"reference" text,
	"notes" text,
	"received_at" timestamp (3) with time zone NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"posted_by_user_id" uuid,
	"posted_at" timestamp (3) with time zone,
	"posting_command_id" uuid,
	"posting_idempotency_key" text,
	"inventory_transaction_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_receipts_state_contract" CHECK ((
				"stock_receipts"."state" = 'draft'
				and "stock_receipts"."posted_by_user_id" is null
				and "stock_receipts"."posted_at" is null
				and "stock_receipts"."posting_command_id" is null
				and "stock_receipts"."posting_idempotency_key" is null
				and "stock_receipts"."inventory_transaction_id" is null
			) or (
				"stock_receipts"."state" = 'posted'
				and "stock_receipts"."posted_by_user_id" is not null
				and "stock_receipts"."posted_at" is not null
				and "stock_receipts"."posting_command_id" is not null
				and "stock_receipts"."posting_idempotency_key" is not null
				and "stock_receipts"."inventory_transaction_id" is not null
			)),
	CONSTRAINT "stock_receipts_supplier_not_blank" CHECK ("stock_receipts"."supplier" is null or length(btrim("stock_receipts"."supplier")) > 0),
	CONSTRAINT "stock_receipts_reference_not_blank" CHECK ("stock_receipts"."reference" is null or length(btrim("stock_receipts"."reference")) > 0)
);
--> statement-breakpoint
CREATE TABLE "stocktake_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"stocktake_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"dimension" "inventory_dimension" NOT NULL,
	"expected_base_quantity" numeric(24, 6) NOT NULL,
	"expected_balance_version" bigint NOT NULL,
	"counted_quantity" numeric(24, 6) NOT NULL,
	"counted_unit_code" text NOT NULL,
	"counted_base_quantity" numeric(24, 6) NOT NULL,
	"variance" numeric(24, 6) NOT NULL,
	"explicit_inventory_value" numeric(20, 6),
	"valuation_confirmed" boolean DEFAULT false NOT NULL,
	"counted_by_user_id" uuid NOT NULL,
	"counted_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stocktake_lines_expected_nonnegative" CHECK ("stocktake_lines"."expected_base_quantity" >= 0),
	CONSTRAINT "stocktake_lines_version_nonnegative" CHECK ("stocktake_lines"."expected_balance_version" >= 0),
	CONSTRAINT "stocktake_lines_count_nonnegative" CHECK ("stocktake_lines"."counted_quantity" >= 0),
	CONSTRAINT "stocktake_lines_base_count_nonnegative" CHECK ("stocktake_lines"."counted_base_quantity" >= 0),
	CONSTRAINT "stocktake_lines_variance_exact" CHECK ("stocktake_lines"."variance" = "stocktake_lines"."counted_base_quantity" - "stocktake_lines"."expected_base_quantity"),
	CONSTRAINT "stocktake_lines_explicit_value_contract" CHECK ((
				"stocktake_lines"."variance" > 0
				and (
					("stocktake_lines"."explicit_inventory_value" is null and not "stocktake_lines"."valuation_confirmed")
					or (
						"stocktake_lines"."explicit_inventory_value" is not null
						and "stocktake_lines"."explicit_inventory_value" >= 0
						and "stocktake_lines"."valuation_confirmed"
					)
				)
			) or (
				"stocktake_lines"."variance" <= 0
				and "stocktake_lines"."explicit_inventory_value" is null
				and not "stocktake_lines"."valuation_confirmed"
			))
);
--> statement-breakpoint
CREATE TABLE "stocktakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"type" "stocktake_type" NOT NULL,
	"state" "stocktake_state" DEFAULT 'draft' NOT NULL,
	"reason" text,
	"counted_at" timestamp (3) with time zone NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"finalized_by_user_id" uuid,
	"finalized_at" timestamp (3) with time zone,
	"posting_command_id" uuid,
	"posting_idempotency_key" text,
	"inventory_transaction_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stocktakes_state_contract" CHECK ((
				"stocktakes"."state" = 'draft'
				and "stocktakes"."finalized_by_user_id" is null
				and "stocktakes"."finalized_at" is null
				and "stocktakes"."posting_command_id" is null
				and "stocktakes"."posting_idempotency_key" is null
				and "stocktakes"."inventory_transaction_id" is null
			) or (
				"stocktakes"."state" = 'finalized'
				and "stocktakes"."finalized_by_user_id" is not null
				and "stocktakes"."finalized_at" is not null
				and "stocktakes"."posting_command_id" is not null
				and "stocktakes"."posting_idempotency_key" is not null
				and "stocktakes"."inventory_transaction_id" is not null
			)),
	CONSTRAINT "stocktakes_reason_not_blank" CHECK ("stocktakes"."reason" is null or length(btrim("stocktakes"."reason")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "inventory_transactions_organization_shop_id_unique" ON "inventory_transactions" USING btree ("organization_id","shop_id","id");
CREATE UNIQUE INDEX "stock_items_workflow_identity_unique" ON "stock_items" USING btree ("organization_id","shop_id","id","family_id","dimension");
CREATE UNIQUE INDEX "stock_items_dimension_identity_unique" ON "stock_items" USING btree ("organization_id","shop_id","id","dimension");
CREATE UNIQUE INDEX "stock_receipts_organization_shop_id_unique" ON "stock_receipts" USING btree ("organization_id","shop_id","id");
CREATE UNIQUE INDEX "stocktakes_organization_shop_id_unique" ON "stocktakes" USING btree ("organization_id","shop_id","id");
--> statement-breakpoint
ALTER TABLE "stock_item_clones" ADD CONSTRAINT "stock_item_clones_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_clones" ADD CONSTRAINT "stock_item_clones_source_identity_fk" FOREIGN KEY ("organization_id","source_shop_id","source_stock_item_id","family_id","dimension") REFERENCES "public"."stock_items"("organization_id","shop_id","id","family_id","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_clones" ADD CONSTRAINT "stock_item_clones_destination_identity_fk" FOREIGN KEY ("organization_id","destination_shop_id","destination_stock_item_id","family_id","dimension") REFERENCES "public"."stock_items"("organization_id","shop_id","id","family_id","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_clones" ADD CONSTRAINT "stock_item_clones_opening_unit_dimension_fk" FOREIGN KEY ("opening_unit_code","dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_item_clones" ADD CONSTRAINT "stock_item_clones_inventory_transaction_fk" FOREIGN KEY ("organization_id","destination_shop_id","inventory_transaction_id") REFERENCES "public"."inventory_transactions"("organization_id","shop_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipt_lines" ADD CONSTRAINT "stock_receipt_lines_receipt_identity_fk" FOREIGN KEY ("organization_id","shop_id","receipt_id") REFERENCES "public"."stock_receipts"("organization_id","shop_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipt_lines" ADD CONSTRAINT "stock_receipt_lines_item_dimension_fk" FOREIGN KEY ("organization_id","shop_id","stock_item_id","dimension") REFERENCES "public"."stock_items"("organization_id","shop_id","id","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipt_lines" ADD CONSTRAINT "stock_receipt_lines_unit_dimension_fk" FOREIGN KEY ("unit_code","dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_posted_by_user_id_app_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_receipts" ADD CONSTRAINT "stock_receipts_inventory_transaction_fk" FOREIGN KEY ("organization_id","shop_id","inventory_transaction_id","posting_command_id","posting_idempotency_key") REFERENCES "public"."inventory_transactions"("organization_id","shop_id","id","command_id","idempotency_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_counted_by_user_id_app_users_id_fk" FOREIGN KEY ("counted_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_stocktake_identity_fk" FOREIGN KEY ("organization_id","shop_id","stocktake_id") REFERENCES "public"."stocktakes"("organization_id","shop_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_item_dimension_fk" FOREIGN KEY ("organization_id","shop_id","stock_item_id","dimension") REFERENCES "public"."stock_items"("organization_id","shop_id","id","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktake_lines" ADD CONSTRAINT "stocktake_lines_unit_dimension_fk" FOREIGN KEY ("counted_unit_code","dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_finalized_by_user_id_app_users_id_fk" FOREIGN KEY ("finalized_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stocktakes" ADD CONSTRAINT "stocktakes_inventory_transaction_fk" FOREIGN KEY ("organization_id","shop_id","inventory_transaction_id","posting_command_id","posting_idempotency_key") REFERENCES "public"."inventory_transactions"("organization_id","shop_id","id","command_id","idempotency_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_item_clones_destination_unique" ON "stock_item_clones" USING btree ("organization_id","destination_stock_item_id");--> statement-breakpoint
CREATE INDEX "stock_item_clones_family_index" ON "stock_item_clones" USING btree ("organization_id","family_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_receipt_lines_receipt_item_unique" ON "stock_receipt_lines" USING btree ("receipt_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "stock_receipt_lines_shop_item_index" ON "stock_receipt_lines" USING btree ("organization_id","shop_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "stock_receipts_shop_received_index" ON "stock_receipts" USING btree ("organization_id","shop_id","received_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stocktake_lines_stocktake_item_unique" ON "stocktake_lines" USING btree ("stocktake_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "stocktake_lines_shop_item_index" ON "stocktake_lines" USING btree ("organization_id","shop_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "stocktakes_shop_counted_index" ON "stocktakes" USING btree ("organization_id","shop_id","counted_at");--> statement-breakpoint
CREATE FUNCTION app_actor_can_finalize_stocktake(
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
CREATE FUNCTION app_guard_receipt_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	linked_source_type text;
	linked_source_id text;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF OLD.state = 'posted'::receipt_state THEN
			RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'posted receipt is immutable';
		END IF;

		RETURN OLD;
	END IF;

	IF OLD.state = 'posted'::receipt_state THEN
		RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'posted receipt is immutable';
	END IF;

	IF NEW.state = 'posted'::receipt_state THEN
		IF NOT app_is_migration_owner() AND NEW.posted_by_user_id <> app_current_actor_user_id() THEN
			RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'receipt poster must be the current actor';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM stock_receipt_lines
			WHERE organization_id = NEW.organization_id
			AND shop_id = NEW.shop_id
			AND receipt_id = NEW.id
		) THEN
			RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'posted receipt requires at least one line';
		END IF;

		SELECT source_type, source_id
		INTO linked_source_type, linked_source_id
		FROM inventory_transactions
		WHERE organization_id = NEW.organization_id
		AND shop_id = NEW.shop_id
		AND id = NEW.inventory_transaction_id;

		IF linked_source_type IS DISTINCT FROM 'receipt' OR linked_source_id IS DISTINCT FROM NEW.id::text THEN
			RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'receipt inventory transaction source mismatch';
		END IF;
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_guard_receipt_line_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	receipt_state_value receipt_state;
	unit_factor numeric;
BEGIN
	SELECT state INTO receipt_state_value
	FROM stock_receipts
	WHERE organization_id = COALESCE(NEW.organization_id, OLD.organization_id)
	AND shop_id = COALESCE(NEW.shop_id, OLD.shop_id)
	AND id = COALESCE(NEW.receipt_id, OLD.receipt_id);

	IF TG_OP = 'DELETE' AND receipt_state_value IS NULL THEN
		RETURN OLD;
	END IF;

	IF receipt_state_value IS DISTINCT FROM 'draft'::receipt_state THEN
		RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'posted receipt lines are immutable';
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;

	SELECT to_base_factor INTO unit_factor
	FROM units
	WHERE code = NEW.unit_code AND dimension = NEW.dimension;

	IF unit_factor IS NULL
		OR NEW.normalized_base_quantity <> NEW.pack_count * NEW.amount_per_pack * unit_factor
		OR NEW.total_value <> NEW.pack_count * NEW.price_per_pack THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'receipt line normalization mismatch';
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_validate_clone_opening() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	unit_factor numeric;
	linked_source_type text;
	linked_source_id text;
BEGIN
	SELECT to_base_factor INTO unit_factor
	FROM units
	WHERE code = NEW.opening_unit_code AND dimension = NEW.dimension;

	IF unit_factor IS NULL OR NEW.opening_base_quantity <> NEW.opening_quantity * unit_factor THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'clone opening quantity normalization mismatch';
	END IF;

	IF NEW.opening_base_quantity > 0 THEN
		IF NEW.opening_unit_cost_snapshot <> round(
			NEW.opening_inventory_value / NEW.opening_base_quantity,
			12
		) THEN
			RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'clone opening cost snapshot mismatch';
		END IF;

		SELECT source_type, source_id
		INTO linked_source_type, linked_source_id
		FROM inventory_transactions
		WHERE organization_id = NEW.organization_id
		AND shop_id = NEW.destination_shop_id
		AND id = NEW.inventory_transaction_id;

		IF linked_source_type IS DISTINCT FROM 'clone' OR linked_source_id IS DISTINCT FROM NEW.id::text THEN
			RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'clone inventory transaction source mismatch';
		END IF;
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_guard_stocktake_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	linked_source_type text;
	linked_source_id text;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF OLD.state = 'finalized'::stocktake_state THEN
			RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'finalized stocktake is immutable';
		END IF;

		RETURN OLD;
	END IF;

	IF OLD.state = 'finalized'::stocktake_state THEN
		RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'finalized stocktake is immutable';
	END IF;

	IF NEW.state = 'finalized'::stocktake_state THEN
		IF NOT app_actor_can_finalize_stocktake(NEW.organization_id, NEW.shop_id) THEN
			RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'actor cannot finalize this stocktake';
		END IF;

		IF NOT app_is_migration_owner() AND NEW.finalized_by_user_id <> app_current_actor_user_id() THEN
			RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'stocktake finalizer must be the current actor';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM stocktake_lines
			WHERE organization_id = NEW.organization_id
			AND shop_id = NEW.shop_id
			AND stocktake_id = NEW.id
		) THEN
			RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'finalized stocktake requires at least one line';
		END IF;

		SELECT source_type, source_id
		INTO linked_source_type, linked_source_id
		FROM inventory_transactions
		WHERE organization_id = NEW.organization_id
		AND shop_id = NEW.shop_id
		AND id = NEW.inventory_transaction_id;

		IF linked_source_type IS DISTINCT FROM 'stocktake' OR linked_source_id IS DISTINCT FROM NEW.id::text THEN
			RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'stocktake inventory transaction source mismatch';
		END IF;
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_guard_stocktake_line_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	stocktake_state_value stocktake_state;
	unit_factor numeric;
BEGIN
	SELECT state INTO stocktake_state_value
	FROM stocktakes
	WHERE organization_id = COALESCE(NEW.organization_id, OLD.organization_id)
	AND shop_id = COALESCE(NEW.shop_id, OLD.shop_id)
	AND id = COALESCE(NEW.stocktake_id, OLD.stocktake_id);

	IF TG_OP = 'DELETE' AND stocktake_state_value IS NULL THEN
		RETURN OLD;
	END IF;

	IF stocktake_state_value IS DISTINCT FROM 'draft'::stocktake_state THEN
		RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'finalized stocktake lines are immutable';
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;

	SELECT to_base_factor INTO unit_factor
	FROM units
	WHERE code = NEW.counted_unit_code AND dimension = NEW.dimension;

	IF unit_factor IS NULL OR NEW.counted_base_quantity <> NEW.counted_quantity * unit_factor THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'stocktake count normalization mismatch';
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_actor_can_finalize_stocktake(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_guard_receipt_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_guard_receipt_line_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_validate_clone_opening() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_guard_stocktake_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_guard_stocktake_line_mutation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER stock_receipts_guard
BEFORE UPDATE OR DELETE ON stock_receipts
FOR EACH ROW EXECUTE FUNCTION app_guard_receipt_mutation();
CREATE TRIGGER stock_receipt_lines_guard
BEFORE INSERT OR UPDATE OR DELETE ON stock_receipt_lines
FOR EACH ROW EXECUTE FUNCTION app_guard_receipt_line_mutation();
CREATE TRIGGER stock_item_clones_validate
BEFORE INSERT ON stock_item_clones
FOR EACH ROW EXECUTE FUNCTION app_validate_clone_opening();
CREATE TRIGGER stock_item_clones_immutable
BEFORE UPDATE OR DELETE ON stock_item_clones
FOR EACH ROW EXECUTE FUNCTION app_reject_immutable_inventory_mutation();
CREATE TRIGGER stocktakes_guard
BEFORE UPDATE OR DELETE ON stocktakes
FOR EACH ROW EXECUTE FUNCTION app_guard_stocktake_mutation();
CREATE TRIGGER stocktake_lines_guard
BEFORE INSERT OR UPDATE OR DELETE ON stocktake_lines
FOR EACH ROW EXECUTE FUNCTION app_guard_stocktake_line_mutation();
--> statement-breakpoint
ALTER TABLE stock_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipts FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_receipt_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE stock_item_clones ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_item_clones FORCE ROW LEVEL SECURITY;
ALTER TABLE stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE stocktakes FORCE ROW LEVEL SECURITY;
ALTER TABLE stocktake_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE stocktake_lines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY stock_receipts_select ON stock_receipts
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY stock_receipts_insert ON stock_receipts
FOR INSERT
WITH CHECK (
	app_actor_can_post_inventory(organization_id, shop_id)
	AND created_by_user_id = app_current_actor_user_id()
);
CREATE POLICY stock_receipts_update ON stock_receipts
FOR UPDATE
USING ( app_actor_can_post_inventory(organization_id, shop_id) )
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
CREATE POLICY stock_receipts_delete ON stock_receipts
FOR DELETE
USING ( app_actor_can_post_inventory(organization_id, shop_id) );
--> statement-breakpoint
CREATE POLICY stock_receipt_lines_select ON stock_receipt_lines
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY stock_receipt_lines_insert ON stock_receipt_lines
FOR INSERT
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
CREATE POLICY stock_receipt_lines_update ON stock_receipt_lines
FOR UPDATE
USING ( app_actor_can_post_inventory(organization_id, shop_id) )
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
CREATE POLICY stock_receipt_lines_delete ON stock_receipt_lines
FOR DELETE
USING ( app_actor_can_post_inventory(organization_id, shop_id) );
--> statement-breakpoint
CREATE POLICY stock_item_clones_select ON stock_item_clones
FOR SELECT
USING (
	app_actor_has_shop(organization_id, source_shop_id)
	AND app_actor_has_shop(organization_id, destination_shop_id)
);
CREATE POLICY stock_item_clones_insert ON stock_item_clones
FOR INSERT
WITH CHECK (
	app_actor_has_shop(organization_id, source_shop_id)
	AND app_actor_can_manage_catalog(organization_id, destination_shop_id)
	AND created_by_user_id = app_current_actor_user_id()
);
--> statement-breakpoint
CREATE POLICY stocktakes_select ON stocktakes
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY stocktakes_insert ON stocktakes
FOR INSERT
WITH CHECK (
	app_actor_can_post_inventory(organization_id, shop_id)
	AND created_by_user_id = app_current_actor_user_id()
);
CREATE POLICY stocktakes_update ON stocktakes
FOR UPDATE
USING ( app_actor_can_post_inventory(organization_id, shop_id) )
WITH CHECK ( app_actor_can_post_inventory(organization_id, shop_id) );
CREATE POLICY stocktakes_delete ON stocktakes
FOR DELETE
USING ( app_actor_can_post_inventory(organization_id, shop_id) );
--> statement-breakpoint
CREATE POLICY stocktake_lines_select ON stocktake_lines
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY stocktake_lines_insert ON stocktake_lines
FOR INSERT
WITH CHECK (
	app_actor_can_post_inventory(organization_id, shop_id)
	AND counted_by_user_id = app_current_actor_user_id()
);
CREATE POLICY stocktake_lines_update ON stocktake_lines
FOR UPDATE
USING ( app_actor_can_post_inventory(organization_id, shop_id) )
WITH CHECK (
	app_actor_can_post_inventory(organization_id, shop_id)
	AND counted_by_user_id = app_current_actor_user_id()
);
CREATE POLICY stocktake_lines_delete ON stocktake_lines
FOR DELETE
USING ( app_actor_can_post_inventory(organization_id, shop_id) );
--> statement-breakpoint
CREATE VIEW stock_item_status
WITH (security_invoker = true)
AS
SELECT
	stock_items.organization_id,
	stock_items.shop_id,
	stock_items.id AS stock_item_id,
	stock_items.name,
	stock_items.low_stock_threshold,
	COALESCE(inventory_balances.quantity, 0)::numeric(24, 6) AS quantity,
	CASE
		WHEN COALESCE(inventory_balances.quantity, 0) < 0 THEN 'negative'
		WHEN COALESCE(inventory_balances.quantity, 0) = 0 THEN 'out'
		WHEN stock_items.low_stock_threshold IS NOT NULL
			AND COALESCE(inventory_balances.quantity, 0) <= stock_items.low_stock_threshold THEN 'low'
		ELSE 'ok'
	END::text AS status
FROM stock_items
LEFT JOIN inventory_balances
	ON inventory_balances.organization_id = stock_items.organization_id
	AND inventory_balances.shop_id = stock_items.shop_id
	AND inventory_balances.stock_item_id = stock_items.id
WHERE stock_items.archived_at IS NULL;
--> statement-breakpoint
REVOKE ALL ON stock_receipts, stock_receipt_lines, stock_item_clones, stocktakes, stocktake_lines FROM PUBLIC;
REVOKE ALL ON stock_item_status FROM PUBLIC;
GRANT USAGE ON TYPE receipt_state TO stock_tooling_runtime;
GRANT USAGE ON TYPE stocktake_state TO stock_tooling_runtime;
GRANT USAGE ON TYPE stocktake_type TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON stock_receipts TO stock_tooling_runtime;
GRANT UPDATE (
	supplier,
	reference,
	notes,
	received_at,
	state,
	posted_by_user_id,
	posted_at,
	posting_command_id,
	posting_idempotency_key,
	inventory_transaction_id,
	updated_at
) ON stock_receipts TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON stock_receipt_lines TO stock_tooling_runtime;
GRANT UPDATE (
	pack_count,
	amount_per_pack,
	unit_code,
	price_per_pack,
	normalized_base_quantity,
	total_value,
	updated_at
) ON stock_receipt_lines TO stock_tooling_runtime;
GRANT SELECT, INSERT ON stock_item_clones TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON stocktakes TO stock_tooling_runtime;
GRANT UPDATE (
	reason,
	counted_at,
	state,
	finalized_by_user_id,
	finalized_at,
	posting_command_id,
	posting_idempotency_key,
	inventory_transaction_id,
	updated_at
) ON stocktakes TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON stocktake_lines TO stock_tooling_runtime;
GRANT UPDATE (
	counted_quantity,
	counted_unit_code,
	counted_base_quantity,
	variance,
	explicit_inventory_value,
	valuation_confirmed,
	counted_by_user_id,
	counted_at,
	updated_at
) ON stocktake_lines TO stock_tooling_runtime;
GRANT SELECT ON stock_item_status TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_actor_can_finalize_stocktake(uuid, uuid) TO stock_tooling_runtime;

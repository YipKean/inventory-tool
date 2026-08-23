CREATE TYPE "public"."production_batch_state" AS ENUM('draft', 'posted');--> statement-breakpoint
CREATE TABLE "production_batch_inputs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"production_batch_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"dimension" "inventory_dimension" NOT NULL,
	"quantity" numeric(24, 6) NOT NULL,
	"unit_code" text NOT NULL,
	"base_quantity" numeric(24, 6) NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_batch_inputs_quantity_positive" CHECK ("production_batch_inputs"."quantity" > 0),
	CONSTRAINT "production_batch_inputs_base_quantity_positive" CHECK ("production_batch_inputs"."base_quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "production_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"state" "production_batch_state" DEFAULT 'draft' NOT NULL,
	"output_stock_item_id" uuid NOT NULL,
	"output_dimension" "inventory_dimension" NOT NULL,
	"output_quantity" numeric(24, 6) NOT NULL,
	"output_unit_code" text NOT NULL,
	"output_base_quantity" numeric(24, 6) NOT NULL,
	"notes" text,
	"produced_at" timestamp (3) with time zone NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"posted_by_user_id" uuid,
	"posted_at" timestamp (3) with time zone,
	"posting_command_id" uuid,
	"posting_idempotency_key" text,
	"inventory_transaction_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_batches_output_quantity_positive" CHECK ("production_batches"."output_quantity" > 0),
	CONSTRAINT "production_batches_output_base_quantity_positive" CHECK ("production_batches"."output_base_quantity" > 0),
	CONSTRAINT "production_batches_notes_not_blank" CHECK ("production_batches"."notes" is null or length(btrim("production_batches"."notes")) > 0),
	CONSTRAINT "production_batches_state_contract" CHECK ((
				"production_batches"."state" = 'draft'
				and "production_batches"."posted_by_user_id" is null
				and "production_batches"."posted_at" is null
				and "production_batches"."posting_command_id" is null
				and "production_batches"."posting_idempotency_key" is null
				and "production_batches"."inventory_transaction_id" is null
			) or (
				"production_batches"."state" = 'posted'
				and "production_batches"."posted_by_user_id" is not null
				and "production_batches"."posted_at" is not null
				and "production_batches"."posting_command_id" is not null
				and "production_batches"."posting_idempotency_key" is not null
				and "production_batches"."inventory_transaction_id" is not null
			))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "production_batches_organization_shop_id_unique" ON "production_batches" USING btree ("organization_id","shop_id","id");--> statement-breakpoint
ALTER TABLE "production_batch_inputs" ADD CONSTRAINT "production_batch_inputs_batch_identity_fk" FOREIGN KEY ("organization_id","shop_id","production_batch_id") REFERENCES "public"."production_batches"("organization_id","shop_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batch_inputs" ADD CONSTRAINT "production_batch_inputs_item_dimension_fk" FOREIGN KEY ("organization_id","shop_id","stock_item_id","dimension") REFERENCES "public"."stock_items"("organization_id","shop_id","id","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batch_inputs" ADD CONSTRAINT "production_batch_inputs_unit_dimension_fk" FOREIGN KEY ("unit_code","dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_posted_by_user_id_app_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_output_item_dimension_fk" FOREIGN KEY ("organization_id","shop_id","output_stock_item_id","output_dimension") REFERENCES "public"."stock_items"("organization_id","shop_id","id","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_output_unit_dimension_fk" FOREIGN KEY ("output_unit_code","output_dimension") REFERENCES "public"."units"("code","dimension") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_batches" ADD CONSTRAINT "production_batches_inventory_transaction_fk" FOREIGN KEY ("organization_id","shop_id","inventory_transaction_id","posting_command_id","posting_idempotency_key") REFERENCES "public"."inventory_transactions"("organization_id","shop_id","id","command_id","idempotency_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "production_batch_inputs_batch_item_unique" ON "production_batch_inputs" USING btree ("production_batch_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "production_batch_inputs_shop_item_index" ON "production_batch_inputs" USING btree ("organization_id","shop_id","stock_item_id");--> statement-breakpoint
CREATE INDEX "production_batches_shop_produced_index" ON "production_batches" USING btree ("organization_id","shop_id","produced_at");
--> statement-breakpoint
CREATE FUNCTION app_guard_production_batch_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	unit_factor numeric;
	linked_source_type text;
	linked_source_id text;
BEGIN
	IF TG_OP = 'DELETE' THEN
		IF OLD.state = 'posted'::production_batch_state THEN
			RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'posted production batch is immutable';
		END IF;

		RETURN OLD;
	END IF;

	IF TG_OP = 'UPDATE' AND OLD.state = 'posted'::production_batch_state THEN
		RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'posted production batch is immutable';
	END IF;

	SELECT to_base_factor INTO unit_factor
	FROM units
	WHERE code = NEW.output_unit_code AND dimension = NEW.output_dimension;

	IF unit_factor IS NULL OR NEW.output_base_quantity <> NEW.output_quantity * unit_factor THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'production output normalization mismatch';
	END IF;

	IF EXISTS (
		SELECT 1 FROM production_batch_inputs
		WHERE organization_id = NEW.organization_id
		AND shop_id = NEW.shop_id
		AND production_batch_id = NEW.id
		AND stock_item_id = NEW.output_stock_item_id
	) THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'production output must differ from every input';
	END IF;

	IF NEW.state = 'posted'::production_batch_state THEN
		IF NOT app_is_migration_owner() AND NEW.posted_by_user_id <> app_current_actor_user_id() THEN
			RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'production batch poster must be the current actor';
		END IF;

		IF NOT EXISTS (
			SELECT 1 FROM production_batch_inputs
			WHERE organization_id = NEW.organization_id
			AND shop_id = NEW.shop_id
			AND production_batch_id = NEW.id
		) THEN
			RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'posted production batch requires at least one input';
		END IF;

		SELECT source_type, source_id
		INTO linked_source_type, linked_source_id
		FROM inventory_transactions
		WHERE organization_id = NEW.organization_id
		AND shop_id = NEW.shop_id
		AND id = NEW.inventory_transaction_id;

		IF linked_source_type IS DISTINCT FROM 'production_batch'
			OR linked_source_id IS DISTINCT FROM NEW.id::text THEN
			RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'production batch inventory transaction source mismatch';
		END IF;
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_guard_production_input_mutation() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
	batch_state production_batch_state;
	output_item_id uuid;
	unit_factor numeric;
BEGIN
	SELECT state, output_stock_item_id
	INTO batch_state, output_item_id
	FROM production_batches
	WHERE organization_id = COALESCE(NEW.organization_id, OLD.organization_id)
	AND shop_id = COALESCE(NEW.shop_id, OLD.shop_id)
	AND id = COALESCE(NEW.production_batch_id, OLD.production_batch_id);

	IF TG_OP = 'DELETE' AND batch_state IS NULL THEN
		RETURN OLD;
	END IF;

	IF batch_state IS DISTINCT FROM 'draft'::production_batch_state THEN
		RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'posted production inputs are immutable';
	END IF;

	IF TG_OP = 'DELETE' THEN
		RETURN OLD;
	END IF;

	IF NEW.stock_item_id = output_item_id THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'production output must differ from every input';
	END IF;

	SELECT to_base_factor INTO unit_factor
	FROM units
	WHERE code = NEW.unit_code AND dimension = NEW.dimension;

	IF unit_factor IS NULL OR NEW.base_quantity <> NEW.quantity * unit_factor THEN
		RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'production input normalization mismatch';
	END IF;

	RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_guard_production_batch_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_guard_production_input_mutation() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER production_batches_guard
BEFORE INSERT OR UPDATE OR DELETE ON production_batches
FOR EACH ROW EXECUTE FUNCTION app_guard_production_batch_mutation();
CREATE TRIGGER production_batch_inputs_guard
BEFORE INSERT OR UPDATE OR DELETE ON production_batch_inputs
FOR EACH ROW EXECUTE FUNCTION app_guard_production_input_mutation();
--> statement-breakpoint
ALTER TABLE production_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_batches FORCE ROW LEVEL SECURITY;
ALTER TABLE production_batch_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE production_batch_inputs FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY production_batches_select ON production_batches
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY production_batches_insert ON production_batches
FOR INSERT
WITH CHECK (
	app_actor_has_shop(organization_id, shop_id)
	AND created_by_user_id = app_current_actor_user_id()
);
CREATE POLICY production_batches_update ON production_batches
FOR UPDATE
USING ( app_actor_has_shop(organization_id, shop_id) )
WITH CHECK ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY production_batches_delete ON production_batches
FOR DELETE
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY production_batch_inputs_select ON production_batch_inputs
FOR SELECT
USING ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY production_batch_inputs_insert ON production_batch_inputs
FOR INSERT
WITH CHECK ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY production_batch_inputs_update ON production_batch_inputs
FOR UPDATE
USING ( app_actor_has_shop(organization_id, shop_id) )
WITH CHECK ( app_actor_has_shop(organization_id, shop_id) );
CREATE POLICY production_batch_inputs_delete ON production_batch_inputs
FOR DELETE
USING ( app_actor_has_shop(organization_id, shop_id) );
--> statement-breakpoint
GRANT USAGE ON TYPE production_batch_state TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON production_batches TO stock_tooling_runtime;
GRANT UPDATE (
	state,
	output_stock_item_id,
	output_dimension,
	output_quantity,
	output_unit_code,
	output_base_quantity,
	notes,
	produced_at,
	posted_by_user_id,
	posted_at,
	posting_command_id,
	posting_idempotency_key,
	inventory_transaction_id,
	updated_at
) ON production_batches TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON production_batch_inputs TO stock_tooling_runtime;
GRANT UPDATE (
	stock_item_id,
	dimension,
	quantity,
	unit_code,
	base_quantity,
	updated_at
) ON production_batch_inputs TO stock_tooling_runtime;

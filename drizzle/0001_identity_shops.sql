CREATE TYPE "public"."app_role" AS ENUM('owner', 'manager', 'staff');--> statement-breakpoint
CREATE TABLE "app_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_subject" text NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_users_email_normalized" CHECK ("app_users"."email" = lower("app_users"."email"))
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"event_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_events_event_type_not_blank" CHECK (length(btrim("audit_events"."event_type")) > 0)
);
--> statement-breakpoint
CREATE TABLE "invitation_shop_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invitation_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"invited_email" text NOT NULL,
	"role" "app_role" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"accepted_at" timestamp (3) with time zone,
	"accepted_by_user_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_email_normalized" CHECK ("invitations"."invited_email" = lower("invitations"."invited_email")),
	CONSTRAINT "invitations_token_hash_length" CHECK (length("invitations"."token_hash") = 64),
	CONSTRAINT "invitations_expiry_after_creation" CHECK ("invitations"."expires_at" > "invitations"."created_at"),
	CONSTRAINT "invitations_acceptance_complete" CHECK (("invitations"."accepted_at" is null and "invitations"."accepted_by_user_id" is null) or ("invitations"."accepted_at" is not null and "invitations"."accepted_by_user_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "app_role" NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"time_zone" text DEFAULT 'Asia/Kuala_Lumpur' NOT NULL,
	"archived_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shops_name_not_blank" CHECK (length(btrim("shops"."name")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_organization_id_id_unique" ON "invitations" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_organization_id_id_unique" ON "memberships" USING btree ("organization_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "shops_organization_id_id_unique" ON "shops" USING btree ("organization_id","id");--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_user_id_app_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_shop_assignments" ADD CONSTRAINT "invitation_shop_assignments_invitation_organization_fk" FOREIGN KEY ("organization_id","invitation_id") REFERENCES "public"."invitations"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitation_shop_assignments" ADD CONSTRAINT "invitation_shop_assignments_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_user_id_app_users_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_user_id_app_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_assignments" ADD CONSTRAINT "shop_assignments_membership_organization_fk" FOREIGN KEY ("organization_id","membership_id") REFERENCES "public"."memberships"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_assignments" ADD CONSTRAINT "shop_assignments_shop_organization_fk" FOREIGN KEY ("organization_id","shop_id") REFERENCES "public"."shops"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shops" ADD CONSTRAINT "shops_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_users_external_subject_unique" ON "app_users" USING btree ("external_subject");--> statement-breakpoint
CREATE INDEX "app_users_email_index" ON "app_users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "audit_events_organization_occurred_index" ON "audit_events" USING btree ("organization_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "invitation_shop_assignments_invitation_shop_unique" ON "invitation_shop_assignments" USING btree ("invitation_id","shop_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_token_hash_unique" ON "invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "invitations_organization_email_index" ON "invitations" USING btree ("organization_id","invited_email");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_organization_user_unique" ON "memberships" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "memberships_user_index" ON "memberships" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shop_assignments_membership_shop_unique" ON "shop_assignments" USING btree ("membership_id","shop_id");--> statement-breakpoint
CREATE INDEX "shop_assignments_shop_index" ON "shop_assignments" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "shops_organization_index" ON "shops" USING btree ("organization_id");
--> statement-breakpoint
DO $$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM pg_roles
		WHERE rolname = 'stock_tooling_runtime'
		AND ( rolsuper OR rolbypassrls OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication )
	) THEN
		RAISE EXCEPTION 'stock_tooling_runtime must remain NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION';
	END IF;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app_current_actor_user_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT NULLIF(current_setting('app.actor_user_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE FUNCTION app_current_actor_membership_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT NULLIF(current_setting('app.actor_membership_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE FUNCTION app_current_actor_organization_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT NULLIF(current_setting('app.actor_organization_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE FUNCTION app_current_actor_role() RETURNS app_role
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT NULLIF(current_setting('app.actor_role', true), '')::app_role
$$;
--> statement-breakpoint
CREATE FUNCTION app_current_actor_shop_ids() RETURNS uuid[]
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT COALESCE(NULLIF(current_setting('app.actor_shop_ids', true), ''), '{}')::uuid[]
$$;
--> statement-breakpoint
CREATE FUNCTION app_is_migration_owner() RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT pg_has_role(current_user, relation.relowner, 'USAGE')
	FROM pg_class AS relation
	WHERE relation.oid = 'public.organizations'::regclass
$$;
--> statement-breakpoint
CREATE FUNCTION app_actor_is_owner(target_organization_id uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT app_is_migration_owner() OR (
		app_current_actor_organization_id() = target_organization_id
		AND app_current_actor_role() = 'owner'::app_role
	)
$$;
--> statement-breakpoint
CREATE FUNCTION app_actor_has_shop(target_organization_id uuid, target_shop_id uuid) RETURNS boolean
LANGUAGE sql STABLE
SET search_path = pg_catalog, public
AS $$
	SELECT app_is_migration_owner() OR (
		app_current_actor_organization_id() = target_organization_id
		AND (
			app_current_actor_role() = 'owner'::app_role
			OR target_shop_id = ANY(app_current_actor_shop_ids())
		)
	)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_current_actor_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_current_actor_membership_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_current_actor_organization_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_current_actor_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_current_actor_shop_ids() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_is_migration_owner() FROM PUBLIC;
REVOKE ALL ON FUNCTION app_actor_is_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_actor_has_shop(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
ALTER TABLE app_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_users FORCE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE shops FORCE ROW LEVEL SECURITY;
ALTER TABLE shop_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE invitation_shop_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitation_shop_assignments FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY organizations_select ON organizations
FOR SELECT
USING (
	app_is_migration_owner()
	OR id = app_current_actor_organization_id()
);
CREATE POLICY organizations_insert ON organizations
FOR INSERT
WITH CHECK ( app_is_migration_owner() );
CREATE POLICY organizations_update ON organizations
FOR UPDATE
USING ( app_actor_is_owner(id) )
WITH CHECK ( app_actor_is_owner(id) );
--> statement-breakpoint
CREATE POLICY app_users_select ON app_users
FOR SELECT
USING (
	app_is_migration_owner()
	OR external_subject = current_setting('app.external_subject', true)
	OR id = app_current_actor_user_id()
	OR EXISTS (
		SELECT 1
		FROM memberships
		WHERE memberships.user_id = app_users.id
		AND memberships.organization_id = app_current_actor_organization_id()
		AND app_current_actor_role() = 'owner'::app_role
	)
);
CREATE POLICY app_users_insert ON app_users
FOR INSERT
WITH CHECK (
	app_is_migration_owner()
	OR (
		external_subject = current_setting('app.external_subject', true)
		AND email = lower(current_setting('app.external_email', true))
	)
);
CREATE POLICY app_users_update ON app_users
FOR UPDATE
USING (
	app_is_migration_owner()
	OR (
		id = app_current_actor_user_id()
		AND external_subject = current_setting('app.external_subject', true)
	)
)
WITH CHECK (
	app_is_migration_owner()
	OR (
		id = app_current_actor_user_id()
		AND external_subject = current_setting('app.external_subject', true)
		AND email = lower(current_setting('app.external_email', true))
	)
);
--> statement-breakpoint
CREATE POLICY memberships_select ON memberships
FOR SELECT
USING (
	app_is_migration_owner()
	OR user_id = app_current_actor_user_id()
	OR app_actor_is_owner(organization_id)
);
CREATE POLICY memberships_insert ON memberships
FOR INSERT
WITH CHECK (
	app_is_migration_owner()
	OR app_actor_is_owner(organization_id)
	OR (
		user_id = app_current_actor_user_id()
		AND EXISTS (
			SELECT 1
			FROM invitations
			WHERE invitations.organization_id = memberships.organization_id
			AND invitations.role = memberships.role
			AND invitations.token_hash = current_setting('app.invitation_hash', true)
			AND invitations.invited_email = lower(current_setting('app.external_email', true))
			AND invitations.accepted_at IS NULL
			AND invitations.expires_at > statement_timestamp()
		)
	)
);
CREATE POLICY memberships_update ON memberships
FOR UPDATE
USING ( app_actor_is_owner(organization_id) )
WITH CHECK ( app_actor_is_owner(organization_id) );
CREATE POLICY memberships_delete ON memberships
FOR DELETE
USING ( app_actor_is_owner(organization_id) );
--> statement-breakpoint
CREATE POLICY shops_select ON shops
FOR SELECT
USING ( app_actor_has_shop(organization_id, id) );
CREATE POLICY shops_insert ON shops
FOR INSERT
WITH CHECK ( app_actor_is_owner(organization_id) );
CREATE POLICY shops_update ON shops
FOR UPDATE
USING ( app_actor_is_owner(organization_id) )
WITH CHECK ( app_actor_is_owner(organization_id) );
CREATE POLICY shops_delete ON shops
FOR DELETE
USING ( app_actor_is_owner(organization_id) );
--> statement-breakpoint
CREATE POLICY shop_assignments_select ON shop_assignments
FOR SELECT
USING (
	app_is_migration_owner()
	OR membership_id = app_current_actor_membership_id()
	OR app_actor_is_owner(organization_id)
);
CREATE POLICY shop_assignments_insert ON shop_assignments
FOR INSERT
WITH CHECK (
	app_is_migration_owner()
	OR app_actor_is_owner(organization_id)
	OR (
		membership_id = app_current_actor_membership_id()
		AND EXISTS (
			SELECT 1
			FROM invitation_shop_assignments
			WHERE invitation_shop_assignments.organization_id = shop_assignments.organization_id
			AND invitation_shop_assignments.shop_id = shop_assignments.shop_id
			AND invitation_shop_assignments.invitation_id::text = current_setting('app.invitation_id', true)
		)
	)
);
CREATE POLICY shop_assignments_delete ON shop_assignments
FOR DELETE
USING ( app_actor_is_owner(organization_id) );
--> statement-breakpoint
CREATE POLICY invitations_select ON invitations
FOR SELECT
USING (
	app_is_migration_owner()
	OR app_actor_is_owner(organization_id)
	OR (
		token_hash = current_setting('app.invitation_hash', true)
		AND invited_email = lower(current_setting('app.external_email', true))
		AND (
			accepted_at IS NULL
			OR accepted_by_user_id = app_current_actor_user_id()
		)
	)
);
CREATE POLICY invitations_insert ON invitations
FOR INSERT
WITH CHECK ( app_actor_is_owner(organization_id) );
CREATE POLICY invitations_update ON invitations
FOR UPDATE
USING (
	app_is_migration_owner()
	OR (
		token_hash = current_setting('app.invitation_hash', true)
		AND invited_email = lower(current_setting('app.external_email', true))
		AND accepted_at IS NULL
	)
)
WITH CHECK (
	app_is_migration_owner()
	OR (
		token_hash = current_setting('app.invitation_hash', true)
		AND invited_email = lower(current_setting('app.external_email', true))
		AND accepted_by_user_id = app_current_actor_user_id()
		AND accepted_at IS NOT NULL
	)
);
--> statement-breakpoint
CREATE POLICY invitation_shop_assignments_select ON invitation_shop_assignments
FOR SELECT
USING (
	app_is_migration_owner()
	OR app_actor_is_owner(organization_id)
	OR EXISTS (
		SELECT 1
		FROM invitations
		WHERE invitations.id = invitation_shop_assignments.invitation_id
		AND invitations.organization_id = invitation_shop_assignments.organization_id
		AND invitations.token_hash = current_setting('app.invitation_hash', true)
		AND invitations.invited_email = lower(current_setting('app.external_email', true))
		AND invitations.accepted_at IS NULL
	)
);
CREATE POLICY invitation_shop_assignments_insert ON invitation_shop_assignments
FOR INSERT
WITH CHECK ( app_actor_is_owner(organization_id) );
CREATE POLICY invitation_shop_assignments_delete ON invitation_shop_assignments
FOR DELETE
USING ( app_actor_is_owner(organization_id) );
--> statement-breakpoint
CREATE POLICY audit_events_select ON audit_events
FOR SELECT
USING (
	app_is_migration_owner()
	OR app_actor_is_owner(organization_id)
);
CREATE POLICY audit_events_insert ON audit_events
FOR INSERT
WITH CHECK (
	app_is_migration_owner()
	OR (
		organization_id = app_current_actor_organization_id()
		AND actor_user_id = app_current_actor_user_id()
	)
);
--> statement-breakpoint
CREATE VIEW actor_accessible_shops
WITH (security_invoker = true)
AS
SELECT id, organization_id, name, time_zone, archived_at, created_at, updated_at
FROM shops;
--> statement-breakpoint
REVOKE ALL ON organizations, app_users, memberships, shops, shop_assignments, invitations, invitation_shop_assignments, audit_events FROM PUBLIC;
REVOKE ALL ON actor_accessible_shops FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO stock_tooling_runtime;
GRANT USAGE ON TYPE app_role TO stock_tooling_runtime;
GRANT SELECT ON organizations TO stock_tooling_runtime;
GRANT UPDATE (name, updated_at) ON organizations TO stock_tooling_runtime;
GRANT SELECT, INSERT ON app_users TO stock_tooling_runtime;
GRANT UPDATE (email, updated_at) ON app_users TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON memberships TO stock_tooling_runtime;
GRANT UPDATE (role, updated_at) ON memberships TO stock_tooling_runtime;
GRANT SELECT, INSERT ON shops TO stock_tooling_runtime;
GRANT UPDATE (name, time_zone, archived_at, updated_at) ON shops TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON shop_assignments TO stock_tooling_runtime;
GRANT SELECT, INSERT ON invitations TO stock_tooling_runtime;
GRANT UPDATE (accepted_at, accepted_by_user_id) ON invitations TO stock_tooling_runtime;
GRANT SELECT, INSERT, DELETE ON invitation_shop_assignments TO stock_tooling_runtime;
GRANT SELECT, INSERT ON audit_events TO stock_tooling_runtime;
GRANT SELECT ON actor_accessible_shops TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_current_actor_user_id() TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_current_actor_membership_id() TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_current_actor_organization_id() TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_current_actor_role() TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_current_actor_shop_ids() TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_is_migration_owner() TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_actor_is_owner(uuid) TO stock_tooling_runtime;
GRANT EXECUTE ON FUNCTION app_actor_has_shop(uuid, uuid) TO stock_tooling_runtime;

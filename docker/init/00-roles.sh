#!/bin/sh
set -eu

psql \
	--set ON_ERROR_STOP=1 \
	--username "$POSTGRES_USER" \
	--dbname "$POSTGRES_DB" \
	--set migration_user="$MIGRATION_DATABASE_USER" \
	--set migration_password="$MIGRATION_DATABASE_PASSWORD" \
	--set runtime_user="$RUNTIME_DATABASE_USER" \
	--set runtime_password="$RUNTIME_DATABASE_PASSWORD" <<'SQL'
SELECT format(
	'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
	:'migration_user',
	:'migration_password'
) WHERE NOT EXISTS ( SELECT FROM pg_roles WHERE rolname = :'migration_user' ) \gexec

SELECT format(
	'CREATE ROLE %I LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
	:'runtime_user',
	:'runtime_password'
) WHERE NOT EXISTS ( SELECT FROM pg_roles WHERE rolname = :'runtime_user' ) \gexec

SELECT format( 'GRANT CONNECT, CREATE ON DATABASE %I TO %I', current_database(), :'migration_user' ) \gexec
SELECT format( 'GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'runtime_user' ) \gexec
SELECT format( 'GRANT USAGE, CREATE ON SCHEMA public TO %I', :'migration_user' ) \gexec
SELECT format( 'GRANT USAGE ON SCHEMA public TO %I', :'runtime_user' ) \gexec
SQL

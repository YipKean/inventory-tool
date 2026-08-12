import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config( { path: ".env.local" } );

const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;

if ( !migrationDatabaseUrl ) {
	throw new Error( "MIGRATION_DATABASE_URL is required. Copy .env.example to .env.local first." );
}

export default defineConfig( {
	dialect: "postgresql",
	schema: "./src/platform/db/schema.ts",
	out: "./drizzle",
	dbCredentials: {
		url: migrationDatabaseUrl,
	},
	strict: true,
	verbose: true,
} );

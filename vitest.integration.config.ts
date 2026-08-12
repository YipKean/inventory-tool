import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { defineConfig } from "vitest/config";

config( { path: ".env.local", quiet: true } );

const rootDirectory = path.dirname( fileURLToPath( import.meta.url ) );

export default defineConfig( {
	resolve: {
		alias: {
			"@": path.resolve( rootDirectory, "src" ),
		},
	},
	test: {
		environment: "node",
		include: ["tests/integration/**/*.integration.test.ts"],
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 30_000,
	},
} );

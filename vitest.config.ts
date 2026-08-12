import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDirectory = path.dirname( fileURLToPath( import.meta.url ) );

export default defineConfig( {
	resolve: {
		alias: {
			"@neondatabase/auth/next/server": path.resolve( rootDirectory, "src/test/neon-auth-server.ts" ),
			"server-only": path.resolve( rootDirectory, "src/test/server-only.ts" ),
			"@": path.resolve( rootDirectory, "src" ),
		},
	},
	test: {
		environment: "jsdom",
		setupFiles: ["./vitest.setup.ts"],
		include: ["src/**/*.test.{ts,tsx}"],
	},
} );

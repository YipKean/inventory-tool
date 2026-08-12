import { describe, expect, it } from "vitest";
import { appEnvironmentSchema, readNeonAuthEnvironment } from "@/platform/env/config";

describe( "appEnvironmentSchema", () => {
	it( "accepts the Foundation locale and time zone", () => {
		const result = appEnvironmentSchema.safeParse( {
			APP_ENV: "test",
			APP_URL: "http://localhost:3000",
			DEFAULT_LOCALE: "en-MY",
			DEFAULT_TIME_ZONE: "Asia/Kuala_Lumpur",
			LOG_LEVEL: "info",
		} );

		expect( result.success ).toBe( true );
	} );
} );

describe( "Neon Auth environment", () => {
	it.each( ["", "https://replace-me.example.com/auth"] )( "treats %j as unconfigured", ( baseUrl ) => {
		expect(
			readNeonAuthEnvironment( {
				NEON_AUTH_BASE_URL: baseUrl,
				NEON_AUTH_COOKIE_SECRET: "a".repeat( 32 ),
			} ),
		).toBeNull();
	} );
} );

import { z } from "zod";

export const appEnvironmentSchema = z.object( {
	APP_ENV: z.enum( ["development", "test", "production"] ),
	APP_URL: z.string().url(),
	DEFAULT_LOCALE: z.literal( "en-MY" ),
	DEFAULT_TIME_ZONE: z.literal( "Asia/Kuala_Lumpur" ),
	LOG_LEVEL: z.enum( ["debug", "info", "warn", "error"] ),
} );

export const serverEnvironmentSchema = appEnvironmentSchema.extend( {
	NEON_AUTH_BASE_URL: z.string().url(),
	NEON_AUTH_COOKIE_SECRET: z.string().min( 32 ),
	RUNTIME_DATABASE_URL: z.string().url(),
} );

export const neonAuthEnvironmentSchema = z.object( {
	NEON_AUTH_BASE_URL: z
		.string()
		.trim()
		.url()
		.refine( ( value ) => !value.toLowerCase().includes( "replace-me" ) ),
	NEON_AUTH_COOKIE_SECRET: z.string().min( 32 ),
} );

export function readNeonAuthEnvironment(
	environment: Record<string, string | undefined> = process.env,
) {
	const result = neonAuthEnvironmentSchema.safeParse( environment );

	return result.success ? result.data : null;
}

export type AppEnvironment = z.infer<typeof appEnvironmentSchema>;
export type ServerEnvironment = z.infer<typeof serverEnvironmentSchema>;

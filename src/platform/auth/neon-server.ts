import "server-only";
import { createNeonAuth, type NeonAuth } from "@neondatabase/auth/next/server";
import type { ExternalPrincipal } from "@/platform/auth/contracts";
import { readNeonAuthEnvironment } from "@/platform/env/config";

export type NeonSessionReader = Readonly<{
	getSession(): Promise<unknown>;
}>;

let configuredAuth: NeonAuth | null | undefined;

export function getNeonAuth() {
	if ( configuredAuth !== undefined ) {
		return configuredAuth;
	}

	const environment = readNeonAuthEnvironment();
	configuredAuth = environment
		? createNeonAuth( {
			baseUrl: environment.NEON_AUTH_BASE_URL,
			cookies: { secret: environment.NEON_AUTH_COOKIE_SECRET },
			logLevel: "warn",
		} )
		: null;

	return configuredAuth;
}

export async function principalFromNeonSession(
	auth: NeonSessionReader,
): Promise<ExternalPrincipal | null> {
	const result = await auth.getSession();
	const data =
		typeof result === "object" && result !== null && "data" in result
			? (
					result as {
						data?: {
							user?: { id?: unknown; email?: unknown; emailVerified?: unknown };
						} | null;
					}
			).data
			: null;
	const subject = typeof data?.user?.id === "string" ? data.user.id.trim() : "";
	const email = typeof data?.user?.email === "string" ? data.user.email.trim().toLowerCase() : "";

	if ( !subject || !email || data?.user?.emailVerified !== true ) {
		return null;
	}

	return { subject, email };
}

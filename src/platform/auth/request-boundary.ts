import "server-only";
import { PostgresAdmissionRepository } from "@/modules/identity/infrastructure/postgres-admission-repository";
import type { AdmissionResult } from "@/modules/identity/application/admission";
import { resolveApplicationAdmission } from "@/modules/identity/application/admission";
import type { ExternalPrincipal } from "@/platform/auth/contracts";
import {
	getNeonAuth,
	principalFromNeonSession,
	type NeonSessionReader,
} from "@/platform/auth/neon-server";
import type {
	ActorTransactionContext,
	ScopedDatabaseRuntime,
} from "@/platform/db/actor-transaction";
import { createNeonDatabase } from "@/platform/db/neon";

type AuthenticatedState = Readonly<{
	status: "authenticated";
	principal: ExternalPrincipal;
	admission: AdmissionResult;
}>;

export type AuthenticatedRequestState =
	| Readonly<{ status: "provider_unconfigured" }>
	| Readonly<{ status: "signed_out" }>
	| AuthenticatedState;

export type AuthenticatedRequestDependencies = Readonly<{
	auth: NeonSessionReader | null;
	createDatabase: ( () => ScopedDatabaseRuntime ) | null;
}>;

export function getAuthenticatedRequestDependencies(): AuthenticatedRequestDependencies {
	const connectionString = process.env.RUNTIME_DATABASE_URL;

	return {
		auth: getNeonAuth(),
		createDatabase: connectionString ? () => createNeonDatabase( connectionString ) : null,
	};
}

async function withDatabase<Result>(
	dependencies: AuthenticatedRequestDependencies,
	work: ( database: ScopedDatabaseRuntime ) => Promise<Result>,
) {
	if ( !dependencies.createDatabase ) {
		throw new AuthenticatedRequestError( "provider_unconfigured" );
	}

	const database = dependencies.createDatabase();

	try {
		return await work( database );
	} finally {
		await database.close();
	}
}

async function resolvePrincipal( auth: NeonSessionReader | null ) {
	return auth ? principalFromNeonSession( auth ) : null;
}

export async function resolveAuthenticatedRequest(
	dependencies: AuthenticatedRequestDependencies = getAuthenticatedRequestDependencies(),
): Promise<AuthenticatedRequestState> {
	if ( !dependencies.auth || !dependencies.createDatabase ) {
		return { status: "provider_unconfigured" };
	}

	const principal = await resolvePrincipal( dependencies.auth );

	if ( !principal ) {
		return { status: "signed_out" };
	}

	const admission = await withDatabase( dependencies, ( database ) =>
		database.runAsPrincipal( principal, ( { transaction } ) =>
			resolveApplicationAdmission( principal, new PostgresAdmissionRepository( transaction ) ),
		),
	);

	return { status: "authenticated", principal, admission };
}

export async function runAuthenticatedActor<Result>(
	organizationId: string,
	work: ( context: ActorTransactionContext ) => Promise<Result>,
	dependencies: AuthenticatedRequestDependencies = getAuthenticatedRequestDependencies(),
) {
	if ( !dependencies.auth || !dependencies.createDatabase ) {
		throw new AuthenticatedRequestError( "provider_unconfigured" );
	}

	const principal = await resolvePrincipal( dependencies.auth );

	if ( !principal ) {
		throw new AuthenticatedRequestError( "signed_out" );
	}

	return withDatabase( dependencies, async ( database ) => {
		const admission = await database.runAsPrincipal( principal, ( { transaction } ) =>
			resolveApplicationAdmission( principal, new PostgresAdmissionRepository( transaction ) ),
		);

		if ( admission.status !== "admitted" ) {
			throw new AuthenticatedRequestError( "no_access" );
		}

		if ( !admission.memberships.some( ( membership ) => membership.organizationId === organizationId ) ) {
			throw new AuthenticatedRequestError( "no_access" );
		}

		return database.runAsActor( { principal, organizationId }, work );
	} );
}

export async function runAuthenticatedPrincipal<Result>(
	work: (
		principal: ExternalPrincipal,
		runAsPrincipal: ScopedDatabaseRuntime["runAsPrincipal"],
	) => Promise<Result>,
	dependencies: AuthenticatedRequestDependencies = getAuthenticatedRequestDependencies(),
) {
	if ( !dependencies.auth || !dependencies.createDatabase ) {
		throw new AuthenticatedRequestError( "provider_unconfigured" );
	}

	const principal = await resolvePrincipal( dependencies.auth );

	if ( !principal ) {
		throw new AuthenticatedRequestError( "signed_out" );
	}

	return withDatabase( dependencies, ( database ) => work( principal, database.runAsPrincipal ) );
}

export async function runAuthenticatedShop<Result>(
	shopId: string,
	work: ( context: ActorTransactionContext ) => Promise<Result>,
	dependencies: AuthenticatedRequestDependencies = getAuthenticatedRequestDependencies(),
) {
	if ( !dependencies.auth || !dependencies.createDatabase ) {
		throw new AuthenticatedRequestError( "provider_unconfigured" );
	}

	const principal = await resolvePrincipal( dependencies.auth );

	if ( !principal ) {
		throw new AuthenticatedRequestError( "signed_out" );
	}

	return withDatabase( dependencies, async ( database ) => {
		const admission = await database.runAsPrincipal( principal, ( { transaction } ) =>
			resolveApplicationAdmission( principal, new PostgresAdmissionRepository( transaction ) ),
		);

		if ( admission.status !== "admitted" ) {
			throw new AuthenticatedRequestError( "no_access" );
		}

		for ( const membership of [...admission.memberships].sort( ( left, right ) =>
			left.organizationId.localeCompare( right.organizationId ),
		) ) {
			const result = await database.runAsActor(
				{ principal, organizationId: membership.organizationId },
				async ( context ) => {
					const shop = await context.transaction.query<{ id: string }>(
						"SELECT id FROM shops WHERE id = $1 AND organization_id = $2 AND archived_at IS NULL",
						[shopId, membership.organizationId],
					);

					return shop.rows[0] ? { found: true as const, value: await work( context ) } : null;
				},
			);

			if ( result?.found ) {
				return result.value;
			}
		}

		throw new AuthenticatedRequestError( "no_access" );
	} );
}

export class AuthenticatedRequestError extends Error {
	readonly code: string;

	constructor( code: string ) {
		super( "The authenticated request cannot access this application resource." );
		this.name = "AuthenticatedRequestError";
		this.code = code;
	}
}

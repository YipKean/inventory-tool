import { describe, expect, it, vi } from "vitest";
import {
	runAuthenticatedActor,
	resolveAuthenticatedRequest,
} from "@/platform/auth/request-boundary";
import type { ScopedDatabaseRuntime } from "@/platform/db/actor-transaction";

function dependencies( admitted = true ) {
	const query = vi.fn( async ( sql: string ) => {
		if ( sql.includes( "FROM app_users" ) ) return { rows: [{ id: "user-one" }], rowCount: 1 };
		if ( sql.includes( "FROM memberships" ) ) {
			return {
				rows: admitted ? [{ id: "member-one", organization_id: "org-one", role: "owner" }] : [],
				rowCount: admitted ? 1 : 0,
			};
		}
		return { rows: [], rowCount: 0 };
	} );
	const runAsPrincipal = vi.fn( async ( _principal, work ) =>
		work( {
			principal: { subject: "subject", email: "user@example.com" },
			user: null,
			transaction: { query },
		} ),
	);
	const runAsActor = vi.fn( async ( _input, work ) =>
		work( { actor: { role: "owner" }, transaction: { query } } ),
	);
	const close = vi.fn( async () => undefined );
	const database = { runAsPrincipal, runAsActor, close } as unknown as ScopedDatabaseRuntime;

	return {
		auth: {
			getSession: async () => ( {
				data: { user: { id: "subject", email: "user@example.com", emailVerified: true } },
			} ),
		},
		createDatabase: () => database,
		runAsPrincipal,
		runAsActor,
		close,
	};
}

describe( "authenticated request boundary", () => {
	it( "distinguishes provider setup, signed-out, and no-access states", async () => {
		await expect(
			resolveAuthenticatedRequest( { auth: null, createDatabase: null } ),
		).resolves.toEqual( {
			status: "provider_unconfigured",
		} );
		await expect(
			resolveAuthenticatedRequest( {
				auth: { getSession: async () => ( { data: null } ) },
				createDatabase: dependencies().createDatabase,
			} ),
		).resolves.toEqual( { status: "signed_out" } );
		await expect( resolveAuthenticatedRequest( dependencies( false ) ) ).resolves.toMatchObject( {
			status: "authenticated",
			admission: { status: "no_access" },
		} );
	} );

	it( "admits through runAsPrincipal then executes only through runAsActor", async () => {
		const context = dependencies();
		const result = await runAuthenticatedActor( "org-one", async () => "ok", context );

		expect( result ).toBe( "ok" );
		expect( context.runAsPrincipal ).toHaveBeenCalledOnce();
		expect( context.runAsActor ).toHaveBeenCalledWith(
			{ principal: { subject: "subject", email: "user@example.com" }, organizationId: "org-one" },
			expect.any( Function ),
		);
		expect( context.close ).toHaveBeenCalledOnce();
	} );
} );

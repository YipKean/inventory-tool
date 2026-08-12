import { describe, expect, it, vi } from "vitest";
import { registerInvitationIdentity } from "@/platform/auth/identity-registration";

describe( "invitation identity registration", () => {
	it( "uses the official email sign-up input without granting application access", async () => {
		const email = vi.fn( async () => ( {
			data: { user: { id: "external-only" } },
			error: undefined,
		} ) );
		const input = { name: "Joe Tan", email: "joe@example.com", password: "password-123" };

		await expect( registerInvitationIdentity( { signUp: { email } }, input ) ).resolves.toEqual( {
			ok: true,
		} );
		expect( email ).toHaveBeenCalledWith( input );
	} );

	it( "returns a bounded provider failure", async () => {
		const email = vi.fn( async () => ( { error: { message: "provider failure" } } ) );
		await expect(
			registerInvitationIdentity(
				{ signUp: { email } },
				{ name: "Joe Tan", email: "joe@example.com", password: "password-123" },
			),
		).resolves.toEqual( { ok: false } );
	} );
} );

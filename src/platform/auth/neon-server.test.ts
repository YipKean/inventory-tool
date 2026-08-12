import { describe, expect, it } from "vitest";
import { principalFromNeonSession } from "@/platform/auth/neon-server";

describe( "Neon Auth session principal adapter", () => {
	it( "maps a verified Neon session user to the narrow external principal", async () => {
		const principal = await principalFromNeonSession( {
			getSession: async () => ( {
				data: {
					user: { id: " neon-subject ", email: " USER@Example.com ", emailVerified: true },
				},
			} ),
		} );

		expect( principal ).toEqual( { subject: "neon-subject", email: "user@example.com" } );
	} );

	it( "rejects a session whose email is not verified", async () => {
		await expect(
			principalFromNeonSession( {
				getSession: async () => ( {
					data: { user: { id: "subject", email: "user@example.com", emailVerified: false } },
				} ),
			} ),
		).resolves.toBeNull();
	} );

	it( "rejects sessions without both identity and verified email", async () => {
		await expect(
			principalFromNeonSession( { getSession: async () => ( { data: { user: { id: "subject" } } } ) } ),
		).resolves.toBeNull();
	} );
} );

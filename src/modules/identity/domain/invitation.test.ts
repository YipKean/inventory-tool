import { describe, expect, it } from "vitest";
import {
	assertInvitationAcceptable,
	createInvitationToken,
	defaultInvitationExpiry,
	hashInvitationToken,
} from "./invitation";

describe( "invitation tokens", () => {
	it( "returns a random raw token and stores a deterministic SHA-256 hash", () => {
		const first = createInvitationToken();
		const second = createInvitationToken();

		expect( first.rawToken ).not.toBe( second.rawToken );
		expect( first.tokenHash ).toHaveLength( 64 );
		expect( first.tokenHash ).toBe( hashInvitationToken( first.rawToken ) );
		expect( first.tokenHash ).not.toContain( first.rawToken );
	} );

	it( "defaults expiry to exactly seven days", () => {
		const now = new Date( "2026-08-12T00:00:00.000Z" );

		expect( defaultInvitationExpiry( now ).toISOString() ).toBe( "2026-08-19T00:00:00.000Z" );
	} );

	it( "rejects expiry, replay, and a mismatched authenticated email", () => {
		const now = new Date( "2026-08-12T00:00:00.000Z" );
		const base = {
			invitedEmail: "owner@example.com",
			expiresAt: new Date( "2026-08-13T00:00:00.000Z" ),
			acceptedAt: null,
		};

		expect( () =>
			assertInvitationAcceptable( { ...base, expiresAt: now }, "owner@example.com", now ),
		).toThrowError( expect.objectContaining( { code: "invitation_expired" } ) );
		expect( () =>
			assertInvitationAcceptable(
				{ ...base, acceptedAt: new Date( "2026-08-11T00:00:00.000Z" ) },
				"owner@example.com",
				now,
			),
		).toThrowError( expect.objectContaining( { code: "invitation_replayed" } ) );
		expect( () => assertInvitationAcceptable( base, "other@example.com", now ) ).toThrowError(
			expect.objectContaining( { code: "invitation_email_mismatch" } ),
		);
	} );
} );

import { createHash, randomBytes } from "node:crypto";

const invitationLifetimeMilliseconds = 7 * 24 * 60 * 60 * 1000;

export type InvitationState = Readonly<{
	invitedEmail: string;
	expiresAt: Date;
	acceptedAt: Date | null;
}>;

export class InvitationError extends Error {
	readonly code:
		| "invalid_invitation"
		| "invitation_expired"
		| "invitation_replayed"
		| "invitation_email_mismatch"
		| "already_member";

	constructor( code: InvitationError["code"], message: string ) {
		super( message );
		this.name = "InvitationError";
		this.code = code;
	}
}

export function normalizeInvitationEmail( email: string ) {
	return email.trim().toLowerCase();
}

export function hashInvitationToken( rawToken: string ) {
	if ( !rawToken ) {
		throw new InvitationError( "invalid_invitation", "The invitation token is missing." );
	}

	return createHash( "sha256" ).update( rawToken, "utf8" ).digest( "hex" );
}

export function createInvitationToken() {
	const rawToken = randomBytes( 32 ).toString( "base64url" );

	return {
		rawToken,
		tokenHash: hashInvitationToken( rawToken ),
	};
}

export function defaultInvitationExpiry( now: Date ) {
	return new Date( now.getTime() + invitationLifetimeMilliseconds );
}

export function assertInvitationAcceptable(
	invitation: InvitationState,
	principalEmail: string,
	now: Date,
) {
	if ( invitation.acceptedAt ) {
		throw new InvitationError( "invitation_replayed", "The invitation has already been accepted." );
	}

	if ( invitation.expiresAt.getTime() <= now.getTime() ) {
		throw new InvitationError( "invitation_expired", "The invitation has expired." );
	}

	if ( invitation.invitedEmail !== normalizeInvitationEmail( principalEmail ) ) {
		throw new InvitationError(
			"invitation_email_mismatch",
			"The authenticated email does not match the invitation.",
		);
	}
}

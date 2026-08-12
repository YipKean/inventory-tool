import {
	assertInvitationAcceptable,
	createInvitationToken,
	defaultInvitationExpiry,
	hashInvitationToken,
	InvitationError,
	normalizeInvitationEmail,
} from "@/modules/identity/domain/invitation";
import {
	assertActorCan,
	type ActorAuthorizationContext,
	type AppRole,
} from "@/modules/identity/domain/permissions";
import type { ExternalPrincipal } from "@/platform/auth/contracts";
import type { PrincipalTransactionRunner } from "@/platform/db/actor-transaction";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export type CreateInvitationInput = Readonly<{
	invitedEmail: string;
	role: AppRole;
	shopIds?: readonly string[];
	expiresAt?: Date;
}>;

export async function createInvitation(
	transaction: ScopedTransaction,
	actor: ActorAuthorizationContext,
	input: CreateInvitationInput,
	now = new Date(),
) {
	assertActorCan( actor, "manageUsers" );

	const invitedEmail = normalizeInvitationEmail( input.invitedEmail );
	const expiresAt = input.expiresAt ?? defaultInvitationExpiry( now );
	const shopIds = [...new Set( input.shopIds ?? [] )].sort();
	const { rawToken, tokenHash } = createInvitationToken();

	if ( !invitedEmail ) {
		throw new InvitationError( "invalid_invitation", "An invited email is required." );
	}

	if ( expiresAt.getTime() <= now.getTime() ) {
		throw new InvitationError( "invitation_expired", "Invitation expiry must be in the future." );
	}

	type InvitationRow = { id: string };
	const invitationResult = await transaction.query<InvitationRow>(
		`INSERT INTO invitations (
			organization_id, invited_email, role, token_hash, expires_at, created_by_user_id, created_at
		 ) VALUES ($1, $2, $3, $4, $5, $6, $7)
		 RETURNING id`,
		[actor.organizationId, invitedEmail, input.role, tokenHash, expiresAt, actor.userId, now],
	);
	const invitationId = invitationResult.rows[0]?.id;

	if ( !invitationId ) {
		throw new InvitationError( "invalid_invitation", "The invitation could not be created." );
	}

	for ( const shopId of shopIds ) {
		await transaction.query(
			`INSERT INTO invitation_shop_assignments (organization_id, invitation_id, shop_id)
			 VALUES ($1, $2, $3)`,
			[actor.organizationId, invitationId, shopId],
		);
	}

	await transaction.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, $2, 'invitation.created', 'invitation', $3, $4::jsonb)`,
		[
			actor.organizationId,
			actor.userId,
			invitationId,
			JSON.stringify( { invitedEmail, role: input.role, shopIds } ),
		],
	);

	return { invitationId, rawToken, expiresAt };
}

export function acceptInvitation(
	runAsPrincipal: PrincipalTransactionRunner,
	principal: ExternalPrincipal,
	rawToken: string,
	now = new Date(),
) {
	return runAsPrincipal( principal, async ( { transaction, user } ) => {
		const principalEmail = normalizeInvitationEmail( principal.email ?? "" );

		if ( !principalEmail ) {
			throw new InvitationError(
				"invitation_email_mismatch",
				"A verified authenticated email is required.",
			);
		}

		const tokenHash = hashInvitationToken( rawToken );
		await transaction.setInvitationContext( tokenHash );

		type UserRow = { id: string };
		const userResult = await transaction.query<UserRow>(
			`INSERT INTO app_users (external_subject, email)
			 VALUES ($1, $2)
			 ON CONFLICT (external_subject) DO UPDATE
			 SET email = excluded.email, updated_at = now()
			 RETURNING id`,
			[principal.subject, principalEmail],
		);
		const userId = userResult.rows[0]?.id ?? user?.id;

		if ( !userId ) {
			throw new InvitationError(
				"invalid_invitation",
				"The application user could not be resolved.",
			);
		}

		await transaction.setActorUser( userId );

		type InvitationRow = {
			id: string;
			organization_id: string;
			invited_email: string;
			role: AppRole;
			expires_at: Date;
			accepted_at: Date | null;
		};
		const invitationResult = await transaction.query<InvitationRow>(
			`SELECT id, organization_id, invited_email, role, expires_at, accepted_at
			 FROM invitations
			 WHERE token_hash = $1
			 FOR UPDATE`,
			[tokenHash],
		);
		const invitation = invitationResult.rows[0];

		if ( !invitation ) {
			throw new InvitationError( "invalid_invitation", "The invitation is invalid or unavailable." );
		}

		assertInvitationAcceptable(
			{
				invitedEmail: invitation.invited_email,
				expiresAt: invitation.expires_at,
				acceptedAt: invitation.accepted_at,
			},
			principalEmail,
			now,
		);
		await transaction.setInvitationContext( tokenHash, invitation.id );

		type MembershipRow = { id: string };
		const existingMembership = await transaction.query<MembershipRow>(
			`SELECT id FROM memberships
			 WHERE organization_id = $1 AND user_id = $2`,
			[invitation.organization_id, userId],
		);

		if ( existingMembership.rows[0] ) {
			throw new InvitationError( "already_member", "The identity is already a member." );
		}

		const membershipResult = await transaction.query<MembershipRow>(
			`INSERT INTO memberships (organization_id, user_id, role)
			 VALUES ($1, $2, $3)
			 RETURNING id`,
			[invitation.organization_id, userId, invitation.role],
		);
		const membershipId = membershipResult.rows[0]?.id;

		if ( !membershipId ) {
			throw new InvitationError( "invalid_invitation", "The membership could not be created." );
		}

		const actorWithoutAssignments: ActorAuthorizationContext = {
			userId,
			membershipId,
			organizationId: invitation.organization_id,
			role: invitation.role,
			assignedShopIds: [],
		};
		await transaction.setActorContext( actorWithoutAssignments );

		type AssignmentRow = { shop_id: string };
		const assignments = await transaction.query<AssignmentRow>(
			`SELECT shop_id FROM invitation_shop_assignments
			 WHERE invitation_id = $1
			 ORDER BY shop_id`,
			[invitation.id],
		);
		const shopIds = assignments.rows.map( ( assignment ) => assignment.shop_id );

		for ( const shopId of shopIds ) {
			await transaction.query(
				`INSERT INTO shop_assignments (organization_id, membership_id, shop_id)
				 VALUES ($1, $2, $3)`,
				[invitation.organization_id, membershipId, shopId],
			);
		}

		const actor = { ...actorWithoutAssignments, assignedShopIds: shopIds };
		await transaction.setActorContext( actor );

		const acceptance = await transaction.query(
			`UPDATE invitations
			 SET accepted_at = $1, accepted_by_user_id = $2
			 WHERE id = $3 AND accepted_at IS NULL`,
			[now, userId, invitation.id],
		);

		if ( acceptance.rowCount !== 1 ) {
			throw new InvitationError( "invitation_replayed", "The invitation has already been accepted." );
		}

		await transaction.query(
			`INSERT INTO audit_events (
				organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
			 ) VALUES ($1, $2, 'invitation.accepted', 'invitation', $3, $4::jsonb)`,
			[
				invitation.organization_id,
				userId,
				invitation.id,
				JSON.stringify( { membershipId, role: invitation.role, shopIds } ),
			],
		);

		return actor;
	} );
}

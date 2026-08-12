import type { ActorAuthorizationContext, AppRole } from "@/modules/identity/domain/permissions";
import type { ExternalPrincipal } from "@/platform/auth/contracts";
import {
	ScopedTransaction,
	type ConnectionFactory,
	type TransactionConnection,
} from "@/platform/db/scoped-transaction";

type ApplicationUser = Readonly<{
	id: string;
	externalSubject: string;
	email: string;
}>;

export type PrincipalTransactionContext = Readonly<{
	principal: ExternalPrincipal;
	user: ApplicationUser | null;
	transaction: ScopedTransaction;
}>;

export type ActorTransactionContext = Readonly<{
	actor: ActorAuthorizationContext;
	transaction: ScopedTransaction;
}>;

export type PrincipalTransactionRunner = <Result>(
	principal: ExternalPrincipal,
	work: ( context: PrincipalTransactionContext ) => Promise<Result>,
) => Promise<Result>;

export type ActorTransactionRunner = <Result>(
	input: Readonly<{
		principal: ExternalPrincipal;
		organizationId: string;
	}>,
	work: ( context: ActorTransactionContext ) => Promise<Result>,
) => Promise<Result>;

export type ScopedDatabaseRuntime = Readonly<{
	runAsPrincipal: PrincipalTransactionRunner;
	runAsActor: ActorTransactionRunner;
	close(): Promise<void>;
}>;

export class ApplicationAccessDeniedError extends Error {
	readonly code = "no_application_access";

	constructor() {
		super( "The authenticated identity has no application membership in this organization." );
		this.name = "ApplicationAccessDeniedError";
	}
}

function normalizePrincipal( principal: ExternalPrincipal ) {
	const subject = principal.subject.trim();
	const email = principal.email?.trim().toLowerCase() ?? "";

	if ( !subject ) {
		throw new ApplicationAccessDeniedError();
	}

	return { subject, email };
}

async function setPrincipalContext(
	connection: TransactionConnection,
	principal: ExternalPrincipal,
) {
	const normalized = normalizePrincipal( principal );

	await connection.query( "SELECT set_config('app.external_subject', $1, true)", [
		normalized.subject,
	] );
	await connection.query( "SELECT set_config('app.external_email', $1, true)", [normalized.email] );
}

async function findApplicationUser( transaction: ScopedTransaction, principal: ExternalPrincipal ) {
	type UserRow = {
		id: string;
		external_subject: string;
		email: string;
	};

	const result = await transaction.query<UserRow>(
		`SELECT id, external_subject, email
		 FROM app_users
		 WHERE external_subject = $1`,
		[principal.subject.trim()],
	);
	const row = result.rows[0];

	if ( !row ) {
		return null;
	}

	return {
		id: row.id,
		externalSubject: row.external_subject,
		email: row.email,
	};
}

async function runTransaction<Result>(
	connectionFactory: ConnectionFactory,
	principal: ExternalPrincipal,
	work: ( context: PrincipalTransactionContext ) => Promise<Result>,
) {
	const connection = await connectionFactory();

	try {
		await connection.query( "BEGIN" );
		await setPrincipalContext( connection, principal );

		const transaction = new ScopedTransaction( connection );
		const user = await findApplicationUser( transaction, principal );

		if ( user ) {
			await transaction.setActorUser( user.id );
		}

		const result = await work( { principal, user, transaction } );
		await connection.query( "COMMIT" );

		return result;
	} catch ( error ) {
		await connection.query( "ROLLBACK" );
		throw error;
	} finally {
		connection.release();
	}
}

function withPrincipalTransaction<Result>(
	connectionFactory: ConnectionFactory,
	principal: ExternalPrincipal,
	work: ( context: PrincipalTransactionContext ) => Promise<Result>,
) {
	return runTransaction( connectionFactory, principal, work );
}

function withActorTransaction<Result>(
	connectionFactory: ConnectionFactory,
	input: Readonly<{
		principal: ExternalPrincipal;
		organizationId: string;
	}>,
	work: ( context: ActorTransactionContext ) => Promise<Result>,
) {
	return runTransaction( connectionFactory, input.principal, async ( principalContext ) => {
		if ( !principalContext.user ) {
			throw new ApplicationAccessDeniedError();
		}

		type MembershipRow = {
			id: string;
			organization_id: string;
			user_id: string;
			role: AppRole;
		};

		const membershipResult = await principalContext.transaction.query<MembershipRow>(
			`SELECT id, organization_id, user_id, role
			 FROM memberships
			 WHERE organization_id = $1
			 AND user_id = $2`,
			[input.organizationId, principalContext.user.id],
		);
		const membership = membershipResult.rows[0];

		if ( !membership ) {
			throw new ApplicationAccessDeniedError();
		}

		const actorWithoutAssignments: ActorAuthorizationContext = {
			userId: principalContext.user.id,
			membershipId: membership.id,
			organizationId: membership.organization_id,
			role: membership.role,
			assignedShopIds: [],
		};
		await principalContext.transaction.setActorContext( actorWithoutAssignments );

		type AssignmentRow = { shop_id: string };
		const assignmentResult = await principalContext.transaction.query<AssignmentRow>(
			`SELECT shop_id
			 FROM shop_assignments
			 WHERE organization_id = $1
			 AND membership_id = $2
			 ORDER BY shop_id`,
			[input.organizationId, membership.id],
		);
		const actor: ActorAuthorizationContext = {
			...actorWithoutAssignments,
			assignedShopIds: assignmentResult.rows.map( ( assignment ) => assignment.shop_id ),
		};
		await principalContext.transaction.setActorContext( actor );

		return work( { actor, transaction: principalContext.transaction } );
	} );
}

export function createScopedTransactionRunners( connectionFactory: ConnectionFactory ) {
	const runAsPrincipal: PrincipalTransactionRunner = ( principal, work ) =>
		withPrincipalTransaction( connectionFactory, principal, work );
	const runAsActor: ActorTransactionRunner = ( input, work ) =>
		withActorTransaction( connectionFactory, input, work );

	return { runAsPrincipal, runAsActor };
}

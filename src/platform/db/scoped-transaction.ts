import type { ActorAuthorizationContext } from "@/modules/identity/domain/permissions";

export type QueryRow = Record<string, unknown>;

export type QueryResult<Row extends QueryRow> = Readonly<{
	rows: Row[];
	rowCount: number | null;
}>;

export interface TransactionConnection {
	query<Row extends QueryRow>( sql: string, parameters?: unknown[] ): Promise<QueryResult<Row>>;
	release(): void;
}

export type ConnectionFactory = () => Promise<TransactionConnection>;

export class ScopedTransaction {
	readonly #connection: TransactionConnection;

	constructor( connection: TransactionConnection ) {
		this.#connection = connection;
	}

	query<Row extends QueryRow>( sql: string, parameters: readonly unknown[] = [] ) {
		return this.#connection.query<Row>( sql, [...parameters] );
	}

	async setActorUser( userId: string ) {
		await this.setLocal( "app.actor_user_id", userId );
	}

	async setInvitationContext( tokenHash: string, invitationId = "" ) {
		await this.setLocal( "app.invitation_hash", tokenHash );
		await this.setLocal( "app.invitation_id", invitationId );
	}

	async setActorContext( actor: ActorAuthorizationContext ) {
		await this.setActorUser( actor.userId );
		await this.setLocal( "app.actor_membership_id", actor.membershipId );
		await this.setLocal( "app.actor_organization_id", actor.organizationId );
		await this.setLocal( "app.actor_role", actor.role );
		await this.setLocal( "app.actor_shop_ids", `{${actor.assignedShopIds.join( "," )}}` );
	}

	private async setLocal( name: string, value: string ) {
		await this.#connection.query( "SELECT set_config($1, $2, true)", [name, value] );
	}
}

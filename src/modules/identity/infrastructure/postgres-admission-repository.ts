import type {
	AdmissionMembership,
	AdmissionRepository,
} from "@/modules/identity/application/admission";
import type { AppRole } from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

export class PostgresAdmissionRepository implements AdmissionRepository {
	readonly #transaction: ScopedTransaction;

	constructor( transaction: ScopedTransaction ) {
		this.#transaction = transaction;
	}

	async findUserByExternalSubject( externalSubject: string ) {
		type UserRow = { id: string };
		const result = await this.#transaction.query<UserRow>(
			"SELECT id FROM app_users WHERE external_subject = $1",
			[externalSubject],
		);

		return result.rows[0] ?? null;
	}

	async listMemberships( userId: string ): Promise<readonly AdmissionMembership[]> {
		type MembershipRow = {
			id: string;
			organization_id: string;
			role: AppRole;
		};
		const result = await this.#transaction.query<MembershipRow>(
			`SELECT id, organization_id, role
			 FROM memberships
			 WHERE user_id = $1
			 ORDER BY organization_id`,
			[userId],
		);

		return result.rows.map( ( row ) => ( {
			id: row.id,
			organizationId: row.organization_id,
			role: row.role,
		} ) );
	}
}

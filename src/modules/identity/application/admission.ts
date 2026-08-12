import type { AppRole } from "@/modules/identity/domain/permissions";
import type { ExternalPrincipal } from "@/platform/auth/contracts";

export type AdmissionMembership = Readonly<{
	id: string;
	organizationId: string;
	role: AppRole;
}>;

export interface AdmissionRepository {
	findUserByExternalSubject( externalSubject: string ): Promise<Readonly<{ id: string }> | null>;
	listMemberships( userId: string ): Promise<readonly AdmissionMembership[]>;
}

type AdmittedResult = Readonly<{
	status: "admitted";
	memberships: readonly AdmissionMembership[];
}>;

type NoAccessResult = Readonly<{
	status: "no_access";
	memberships: readonly [];
}>;

export type AdmissionResult = AdmittedResult | NoAccessResult;

export async function resolveApplicationAdmission(
	principal: ExternalPrincipal,
	repository: AdmissionRepository,
): Promise<AdmissionResult> {
	const user = await repository.findUserByExternalSubject( principal.subject );

	if ( !user ) {
		return { status: "no_access", memberships: [] };
	}

	const memberships = await repository.listMemberships( user.id );

	if ( memberships.length === 0 ) {
		return { status: "no_access", memberships: [] };
	}

	return { status: "admitted", memberships };
}

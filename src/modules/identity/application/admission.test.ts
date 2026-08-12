import { describe, expect, it, vi } from "vitest";
import { resolveApplicationAdmission, type AdmissionRepository } from "./admission";

describe( "resolveApplicationAdmission", () => {
	it( "denies an authenticated identity that has no application user", async () => {
		const repository: AdmissionRepository = {
			findUserByExternalSubject: vi.fn().mockResolvedValue( null ),
			listMemberships: vi.fn(),
		};

		await expect(
			resolveApplicationAdmission( { subject: "external-user" }, repository ),
		).resolves.toEqual( { status: "no_access", memberships: [] } );
		expect( repository.listMemberships ).not.toHaveBeenCalled();
	} );

	it( "denies an application user with no accepted membership", async () => {
		const repository: AdmissionRepository = {
			findUserByExternalSubject: vi.fn().mockResolvedValue( { id: "user" } ),
			listMemberships: vi.fn().mockResolvedValue( [] ),
		};

		await expect(
			resolveApplicationAdmission( { subject: "external-user" }, repository ),
		).resolves.toEqual( { status: "no_access", memberships: [] } );
	} );

	it( "admits only through accepted application memberships", async () => {
		const memberships = [
			{ id: "membership", organizationId: "organization", role: "owner" },
		] as const;
		const repository: AdmissionRepository = {
			findUserByExternalSubject: vi.fn().mockResolvedValue( { id: "user" } ),
			listMemberships: vi.fn().mockResolvedValue( memberships ),
		};

		await expect(
			resolveApplicationAdmission( { subject: "external-user" }, repository ),
		).resolves.toEqual( { status: "admitted", memberships } );
	} );
} );

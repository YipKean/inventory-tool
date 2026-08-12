export type InvitationIdentityInput = Readonly<{
	name: string;
	email: string;
	password: string;
}>;

export type InvitationIdentityAuth = Readonly<{
	signUp: Readonly<{
		email( input: InvitationIdentityInput ): Promise<Readonly<{ error?: unknown }>>;
	}>;
}>;

export async function registerInvitationIdentity(
	auth: InvitationIdentityAuth,
	input: InvitationIdentityInput,
) {
	const result = await auth.signUp.email( input );

	return result.error ? { ok: false as const } : { ok: true as const };
}

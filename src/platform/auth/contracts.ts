export type ExternalPrincipal = Readonly<{
	subject: string;
	email?: string;
}>;

export interface IdentityProvider {
	getPrincipal(): Promise<ExternalPrincipal | null>;
}

export interface SessionVerifier {
	verify( request: Request ): Promise<ExternalPrincipal | null>;
}

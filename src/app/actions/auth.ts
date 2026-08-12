"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { acceptInvitation } from "@/modules/identity/application/invitations";
import { getNeonAuth } from "@/platform/auth/neon-server";
import { registerInvitationIdentity } from "@/platform/auth/identity-registration";
import { runAuthenticatedPrincipal } from "@/platform/auth/request-boundary";

export type AuthActionState = Readonly<{
	status: "idle" | "error";
	messageKey?: string;
	field?: "name" | "email" | "password" | "token";
}>;

const signInInput = z.object( {
	email: z.email(),
	password: z.string().min( 8 ),
} );

const signUpInput = signInInput.extend( { name: z.string().trim().min( 1 ).max( 200 ) } );

export async function signInAction(
	_previous: AuthActionState,
	formData: FormData,
): Promise<AuthActionState> {
	const auth = getNeonAuth();

	if ( !auth ) {
		return { status: "error", messageKey: "providerUnconfigured" };
	}

	const input = signInInput.safeParse( {
		email: formData.get( "email" ),
		password: formData.get( "password" ),
	} );

	if ( !input.success ) {
		const field = input.error.issues[0]?.path[0];
		return {
			status: "error",
			messageKey: "invalidCredentials",
			field: field === "password" ? "password" : "email",
		};
	}

	const result = await auth.signIn.email( input.data );

	if ( result.error ) {
		return { status: "error", messageKey: "signInFailed" };
	}

	redirect( "/shops" );
}

export async function signUpAction(
	_previous: AuthActionState,
	formData: FormData,
): Promise<AuthActionState> {
	const auth = getNeonAuth();

	if ( !auth ) {
		return { status: "error", messageKey: "providerUnconfigured" };
	}

	const input = signUpInput.safeParse( {
		name: formData.get( "name" ),
		email: formData.get( "email" ),
		password: formData.get( "password" ),
	} );

	if ( !input.success ) {
		const field = input.error.issues[0]?.path[0];
		return {
			status: "error",
			messageKey: "invalidRegistration",
			field: field === "name" || field === "password" ? field : "email",
		};
	}

	const result = await registerInvitationIdentity( auth, input.data );

	return result.ok
		? { status: "idle", messageKey: "registrationPending" }
		: { status: "error", messageKey: "registrationFailed" };
}

export async function signOutAction() {
	const auth = getNeonAuth();

	if ( auth ) {
		await auth.signOut();
	}

	redirect( "/sign-in" );
}

export async function acceptInvitationAction(
	_previous: AuthActionState,
	formData: FormData,
): Promise<AuthActionState> {
	const token = z.string().min( 16 ).safeParse( formData.get( "token" ) );

	if ( !token.success ) {
		return { status: "error", messageKey: "invalidInvitation", field: "token" };
	}

	try {
		await runAuthenticatedPrincipal( ( principal, runAsPrincipal ) =>
			acceptInvitation( runAsPrincipal, principal, token.data ),
		);
	} catch {
		return { status: "error", messageKey: "invitationFailed", field: "token" };
	}

	redirect( "/shops" );
}

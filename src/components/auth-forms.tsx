"use client";

import { useActionState } from "react";
import {
	acceptInvitationAction,
	signInAction,
	signUpAction,
	type AuthActionState,
} from "@/app/actions/auth";

const initialState: AuthActionState = { status: "idle" };

type SignInLabels = Readonly<{
	email: string;
	password: string;
	submit: string;
	providerUnconfigured: string;
	invalidCredentials: string;
	signInFailed: string;
}>;

export function SignInForm( { labels }: Readonly<{ labels: SignInLabels }> ) {
	const [state, action, pending] = useActionState( signInAction, initialState );
	const error = state.messageKey ? labels[state.messageKey as keyof SignInLabels] : null;

	return (
		<form action={action} className="form-stack" noValidate>
			<label>
				<span>{labels.email}</span>
				<input
					aria-describedby={state.field === "email" ? "sign-in-error" : undefined}
					aria-invalid={state.field === "email" || undefined}
					autoComplete="email"
					name="email"
					type="email"
					required
				/>
			</label>
			<label>
				<span>{labels.password}</span>
				<input
					aria-describedby={state.field === "password" ? "sign-in-error" : undefined}
					aria-invalid={state.field === "password" || undefined}
					autoComplete="current-password"
					name="password"
					type="password"
					required
				/>
			</label>
			{error ? (
				<p className="form-error" id="sign-in-error" role="alert">
					{error}
				</p>
			) : null}
			<button className="primary-button" disabled={pending} type="submit">
				{labels.submit}
			</button>
		</form>
	);
}

type SignUpLabels = Readonly<{
	name: string;
	email: string;
	password: string;
	submit: string;
	providerUnconfigured: string;
	invalidRegistration: string;
	registrationFailed: string;
	registrationPending: string;
}>;

export function InvitationIdentityForm( { labels }: Readonly<{ labels: SignUpLabels }> ) {
	const [state, action, pending] = useActionState( signUpAction, initialState );
	const message = state.messageKey ? labels[state.messageKey as keyof SignUpLabels] : null;

	return (
		<form action={action} className="form-stack" noValidate>
			<label>
				<span>{labels.name}</span>
				<input autoComplete="name" name="name" required />
			</label>
			<label>
				<span>{labels.email}</span>
				<input autoComplete="email" name="email" type="email" required />
			</label>
			<label>
				<span>{labels.password}</span>
				<input autoComplete="new-password" name="password" type="password" required />
			</label>
			{message ? (
				<p
					className={state.status === "error" ? "form-error" : "notice"}
					role={state.status === "error" ? "alert" : "status"}
				>
					{message}
				</p>
			) : null}
			<button className="primary-button" disabled={pending} type="submit">
				{labels.submit}
			</button>
		</form>
	);
}

type InvitationLabels = Readonly<{
	token: string;
	submit: string;
	invalidInvitation: string;
	invitationFailed: string;
}>;

export function InvitationAcceptanceForm( { labels }: Readonly<{ labels: InvitationLabels }> ) {
	const [state, action, pending] = useActionState( acceptInvitationAction, initialState );
	const error = state.messageKey ? labels[state.messageKey as keyof InvitationLabels] : null;

	return (
		<form action={action} className="form-stack" noValidate>
			<label>
				<span>{labels.token}</span>
				<input
					aria-describedby={error ? "invitation-error" : undefined}
					aria-invalid={Boolean( error ) || undefined}
					autoComplete="off"
					name="token"
					required
				/>
			</label>
			{error ? (
				<p className="form-error" id="invitation-error" role="alert">
					{error}
				</p>
			) : null}
			<button className="primary-button" disabled={pending} type="submit">
				{labels.submit}
			</button>
		</form>
	);
}

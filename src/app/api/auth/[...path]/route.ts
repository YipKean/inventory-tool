import { getNeonAuth } from "@/platform/auth/neon-server";

const auth = getNeonAuth();

async function providerUnavailable() {
	return Response.json(
		{ code: "auth_provider_not_configured", message: "Neon Auth is not configured." },
		{ status: 503 },
	);
}

const handlers = auth?.handler();

export const GET = handlers?.GET ?? providerUnavailable;
export const POST = handlers?.POST ?? providerUnavailable;
export const PUT = handlers?.PUT ?? providerUnavailable;
export const DELETE = handlers?.DELETE ?? providerUnavailable;
export const PATCH = handlers?.PATCH ?? providerUnavailable;

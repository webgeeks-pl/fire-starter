import * as client from 'openid-client';
import type { Session } from './session';

/** Holds the PKCE verifier and state between leaving for the provider and coming back. */
export const pendingCookie = 'sign-in';

let configuration: Promise<client.Configuration> | undefined;

/** The provider's endpoints and keys, discovered once from OIDC_ISSUER (Keycloak locally, see docs/auth.md). */
export function oidc(): Promise<client.Configuration> {
	configuration ??= discover().catch((error: unknown) => {
		// Try again next time, e.g. once Keycloak has finished starting.
		configuration = undefined;
		throw error;
	});
	return configuration;
}

async function discover(): Promise<client.Configuration> {
	const issuer = new URL(process.env['OIDC_ISSUER'] ?? '<%= oidcIssuer %>');
	const clientId = process.env['OIDC_CLIENT_ID'] ?? '<%= oidcClientId %>';
	// Keycloak runs on plain http locally; any other provider must use https.
	const options = issuer.protocol === 'http:' ? { execute: [client.allowInsecureRequests] } : undefined;
	return client.discovery(issuer, clientId, undefined, client.None(), options);
}

export function sessionFrom(
	tokens: client.TokenEndpointResponse & client.TokenEndpointResponseHelpers,
	previous?: Session,
): Session {
	const claims = tokens.claims();
	return {
		accessToken: tokens.access_token,
		// Refresh responses may leave out the refresh token or the user's details; keep the ones we had.
		refreshToken: tokens.refresh_token ?? previous?.refreshToken,
		expiresAt: Date.now() + (tokens.expiresIn() ?? 300) * 1000,
		name: String(claims?.['name'] ?? claims?.['preferred_username'] ?? previous?.name ?? 'Signed in'),
	};
}

/** A fresh access token, or null when the provider no longer accepts the refresh token. */
export async function refreshSession(session: Session): Promise<Session | null> {
	if (!session.refreshToken) {
		return null;
	}
	try {
		return sessionFrom(await client.refreshTokenGrant(await oidc(), session.refreshToken), session);
	} catch {
		return null;
	}
}

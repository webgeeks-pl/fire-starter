import { type NextRequest, NextResponse } from 'next/server';
import * as client from 'openid-client';
import { oidc, pendingCookie } from '@/lib/oidc';
import { safeReturnTo } from '@/lib/return-to';

/** Sends the browser to the provider's sign-in page, with PKCE so a stolen code is useless on its own. */
export async function GET(request: NextRequest) {
	const verifier = client.randomPKCECodeVerifier();
	const state = client.randomState();
	const url = client.buildAuthorizationUrl(await oidc(), {
		redirect_uri: new URL('/auth/callback', request.nextUrl.origin).href,
		scope: 'openid profile email',
		code_challenge: await client.calculatePKCECodeChallenge(verifier),
		code_challenge_method: 'S256',
		state,
	});
	const response = NextResponse.redirect(url);
	// Short-lived: ties the callback to this browser's sign-in.
	response.cookies.set(
		pendingCookie,
		JSON.stringify({ verifier, state, returnTo: safeReturnTo(request.nextUrl.searchParams.get('returnTo')) }),
		{ httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/auth', maxAge: 600 },
	);
	return response;
}

import { type NextRequest, NextResponse } from 'next/server';
import * as client from 'openid-client';
import { oidc, pendingCookie, sessionFrom } from '@/lib/oidc';
import { safeReturnTo } from '@/lib/return-to';
import { sealSession, sessionCookie, sessionCookieOptions } from '@/lib/session';

/** The provider sends the browser back here with a code, which becomes the session. */
export async function GET(request: NextRequest) {
	const pending = parsePending(request.cookies.get(pendingCookie)?.value);
	if (!pending) {
		return NextResponse.redirect(new URL('/', request.nextUrl.origin));
	}
	const tokens = await client.authorizationCodeGrant(await oidc(), new URL(request.url), {
		pkceCodeVerifier: pending.verifier,
		expectedState: pending.state,
	});
	const response = NextResponse.redirect(new URL(safeReturnTo(pending.returnTo), request.nextUrl.origin));
	response.cookies.set(sessionCookie, await sealSession(sessionFrom(tokens)), sessionCookieOptions);
	response.cookies.delete({ name: pendingCookie, path: '/auth' });
	return response;
}

function parsePending(value: string | undefined): { verifier: string; state: string; returnTo: string } | null {
	try {
		return value ? (JSON.parse(value) as { verifier: string; state: string; returnTo: string }) : null;
	} catch {
		return null;
	}
}

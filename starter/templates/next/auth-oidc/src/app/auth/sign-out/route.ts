import { type NextRequest, NextResponse } from 'next/server';
import * as client from 'openid-client';
import { oidc } from '@/lib/oidc';
import { sessionCookie } from '@/lib/session';

/** Ends the session here and at the provider. POST only, so a link elsewhere can't sign someone out. */
export async function POST(request: NextRequest) {
	const url = client.buildEndSessionUrl(await oidc(), {
		client_id: process.env['OIDC_CLIENT_ID'] ?? '<%= oidcClientId %>',
		post_logout_redirect_uri: new URL('/', request.nextUrl.origin).href,
	});
	const response = NextResponse.redirect(url, 303);
	response.cookies.delete(sessionCookie);
	return response;
}

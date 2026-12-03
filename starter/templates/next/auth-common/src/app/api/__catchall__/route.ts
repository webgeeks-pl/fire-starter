import type { NextRequest } from 'next/server';
import { accessToken } from '@/lib/access-token';

// Deployments set API_URL; locally the API runs on its development port.
const apiUrl = process.env['API_URL'] ?? '<%= apiUrl %>';

// fetch has already decoded the body, so these would describe it wrongly.
const dropped = ['content-encoding', 'content-length', 'transfer-encoding'];

/**
 * Forwards browser calls to /api on to the API, adding the signed-in user's access token. The token stays on the
 * server: the browser only holds an httpOnly cookie, so scripts on the page can't read it.
 */
async function forward(request: NextRequest): Promise<Response> {
	const headers = new Headers(request.headers);
	headers.delete('cookie');
	headers.delete('host');
	const token = await accessToken();
	if (token) {
		headers.set('authorization', `Bearer ${token}`);
	}
	const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
	const response = await fetch(new URL(request.nextUrl.pathname + request.nextUrl.search, apiUrl), {
		method: request.method,
		headers,
		body: hasBody ? await request.arrayBuffer() : undefined,
		redirect: 'manual',
	});
	const responseHeaders = new Headers(response.headers);
	for (const name of dropped) {
		responseHeaders.delete(name);
	}
	return new Response(response.body, { status: response.status, headers: responseHeaders });
}

export { forward as DELETE, forward as GET, forward as PATCH, forward as POST, forward as PUT };

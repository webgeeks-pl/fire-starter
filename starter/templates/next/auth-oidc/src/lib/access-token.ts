import { cookies } from 'next/headers';
import { openSession, sessionCookie } from './session';

/** The signed-in user's access token for this request (proxy.ts has already refreshed it if needed). */
export async function accessToken(): Promise<string | undefined> {
	return (await openSession((await cookies()).get(sessionCookie)?.value))?.accessToken;
}

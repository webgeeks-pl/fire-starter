import { EncryptJWT, jwtDecrypt } from 'jose';

/** What the session cookie holds. The browser can't read it: it's encrypted and httpOnly. */
export interface Session {
	accessToken: string;
	refreshToken?: string;
	/** Milliseconds since the epoch. */
	expiresAt: number;
	name: string;
}

export const sessionCookie = 'session';
const maxAge = 60 * 60 * 24 * 7;

export const sessionCookieOptions = {
	httpOnly: true,
	sameSite: 'lax' as const,
	secure: process.env.NODE_ENV === 'production',
	path: '/',
	maxAge,
};

async function key(): Promise<Uint8Array> {
	const secret = process.env['SESSION_SECRET'];
	if (!secret) {
		throw new Error('SESSION_SECRET is missing. Run just secrets-sync, or see docs/auth.md.');
	}
	// Any length of secret becomes the 32-byte key A256GCM needs.
	return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)));
}

export async function sealSession(session: Session): Promise<string> {
	return new EncryptJWT({ ...session })
		.setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
		.setIssuedAt()
		.setExpirationTime(`${maxAge}s`)
		.encrypt(await key());
}

/** The session in a cookie value, or null when there is none or it doesn't decrypt (e.g. the secret changed). */
export async function openSession(value: string | undefined): Promise<Session | null> {
	if (!value) {
		return null;
	}
	try {
		const { payload } = await jwtDecrypt(value, await key());
		return payload as unknown as Session;
	} catch {
		return null;
	}
}

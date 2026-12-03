import { type User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { useSyncExternalStore } from 'react';
import type { LoaderFunctionArgs } from 'react-router';
import { appConfig } from './config';

export interface SignedInUser {
	name: string;
}

const callbackPath = '/auth/callback';
const listeners = new Set<() => void>();
let manager: UserManager | undefined;
let current: User | null = null;
let user: SignedInUser | null = null;

/**
 * Signs users in with the OpenID Connect provider in /config.json (Keycloak locally, see docs/auth.md) and keeps
 * their access token fresh. Runs before the app renders, so the return from the provider never reaches the router.
 */
export async function initAuth(): Promise<void> {
	const { authority, clientId } = appConfig().auth;
	manager = new UserManager({
		authority,
		client_id: clientId,
		redirect_uri: `${location.origin}${callbackPath}`,
		post_logout_redirect_uri: location.origin,
		scope: 'openid profile email',
		// Survives reloads and new tabs; renewal uses the refresh token, so no hidden iframes.
		userStore: new WebStorageStateStore({ store: localStorage }),
		automaticSilentRenew: true,
	});
	manager.events.addUserLoaded(set);
	manager.events.addUserUnloaded(() => set(null));

	if (location.pathname === callbackPath) {
		const signedIn = await manager.signinRedirectCallback();
		history.replaceState(null, '', typeof signedIn.state === 'string' ? signedIn.state : '/');
		set(signedIn);
		return;
	}
	let stored = await manager.getUser();
	if (stored?.expired) {
		stored = await manager.signinSilent().catch(async () => {
			await manager?.removeUser();
			return null;
		});
	}
	set(stored);
}

export function signIn(returnTo = location.pathname + location.search): Promise<void> {
	return requireManager().signinRedirect({ state: returnTo });
}

export function signOut(): Promise<void> {
	return requireManager().signoutRedirect();
}

export function accessToken(): string | undefined {
	return current?.access_token;
}

/** The signed-in user, or null; components re-render when it changes. */
export function useUser(): SignedInUser | null {
	return useSyncExternalStore(subscribe, () => user);
}

/** Route loader for pages that change data: signed-out users sign in first and come back to the same page. */
export async function requireSignIn({ request }: LoaderFunctionArgs): Promise<null> {
	if (user) {
		return null;
	}
	const url = new URL(request.url);
	await signIn(url.pathname + url.search);
	// The browser is on its way to the sign-in page; render nothing meanwhile.
	return new Promise<never>(() => undefined);
}

function requireManager(): UserManager {
	if (!manager) {
		throw new Error('Auth was used before initAuth().');
	}
	return manager;
}

function set(next: User | null): void {
	current = next;
	user = next ? { name: next.profile.name ?? next.profile.preferred_username ?? 'Signed in' } : null;
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

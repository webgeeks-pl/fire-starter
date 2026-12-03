import type { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { type User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { AppConfigService } from './app-config';

export interface SignedInUser {
	name: string;
}

const callbackPath = '/auth/callback';

/**
 * Signs users in with the OpenID Connect provider in /config.json (Keycloak locally, see docs/auth.md) and keeps
 * their access token fresh.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
	private readonly config = inject(AppConfigService);
	private manager?: UserManager;
	private current: User | null = null;

	readonly user = signal<SignedInUser | null>(null);

	/** Runs before the first navigation, so the return from the provider never reaches the router. */
	async init(): Promise<void> {
		const { authority, clientId } = this.config.value.auth;
		const manager = new UserManager({
			authority,
			client_id: clientId,
			redirect_uri: `${location.origin}${callbackPath}`,
			post_logout_redirect_uri: location.origin,
			scope: 'openid profile email',
			// Survives reloads and new tabs; renewal uses the refresh token, so no hidden iframes.
			userStore: new WebStorageStateStore({ store: localStorage }),
			automaticSilentRenew: true,
		});
		this.manager = manager;
		manager.events.addUserLoaded((user) => this.set(user));
		manager.events.addUserUnloaded(() => this.set(null));

		if (location.pathname === callbackPath) {
			const user = await manager.signinRedirectCallback();
			history.replaceState(null, '', typeof user.state === 'string' ? user.state : '/');
			this.set(user);
			return;
		}
		let user = await manager.getUser();
		if (user?.expired) {
			user = await manager.signinSilent().catch(async () => {
				await manager.removeUser();
				return null;
			});
		}
		this.set(user);
	}

	signIn(returnTo = location.pathname + location.search): Promise<void> {
		return this.require().signinRedirect({ state: returnTo });
	}

	signOut(): Promise<void> {
		return this.require().signoutRedirect();
	}

	accessToken(): string | undefined {
		return this.current?.access_token;
	}

	private require(): UserManager {
		if (!this.manager) {
			throw new Error('AuthService was used before init().');
		}
		return this.manager;
	}

	private set(user: User | null): void {
		this.current = user;
		this.user.set(
			user ? { name: user.profile.name ?? user.profile.preferred_username ?? 'Signed in' } : null,
		);
	}
}

/** Sends the access token with calls to our API only, never to other sites. */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
	const token = inject(AuthService).accessToken();
	if (!token || !request.url.startsWith('/api/')) {
		return next(request);
	}
	return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};

/** For pages that change data: signed-out users sign in first and come back to the same page. */
export const signedIn: CanActivateFn = async (_route, state) => {
	const auth = inject(AuthService);
	if (auth.user()) {
		return true;
	}
	await auth.signIn(state.url);
	return false;
};

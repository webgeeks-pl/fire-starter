import type { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { AppConfigService } from './app-config';

export interface SignedInUser {
	name: string;
}

/**
 * Signs users in with the Supabase project in /config.json (see docs/auth.md). supabase-js keeps the session in
 * localStorage and refreshes the access token itself.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
	private readonly config = inject(AppConfigService);
	private readonly router = inject(Router);
	private client?: SupabaseClient;
	private session: Session | null = null;

	readonly user = signal<SignedInUser | null>(null);

	/** Whether the Supabase project is set up yet; until then the app runs signed out. */
	get connected(): boolean {
		return this.client !== undefined;
	}

	async init(): Promise<void> {
		const { url, publishableKey } = this.config.value.supabase;
		if (!url || !publishableKey) {
			return;
		}
		this.client = createClient(url, publishableKey);
		const { data } = await this.client.auth.getSession();
		this.set(data.session);
		this.client.auth.onAuthStateChange((_event, session) => this.set(session));
	}

	/** Supabase signs in on a page of our own: features/sign-in. */
	async signIn(returnTo = location.pathname + location.search): Promise<void> {
		await this.router.navigate(['/sign-in'], { queryParams: { returnTo } });
	}

	/** Returns the error to show, or nothing when it worked. */
	async signInWithPassword(email: string, password: string): Promise<string | undefined> {
		if (!this.client) {
			return "Supabase isn't connected yet: see docs/auth.md.";
		}
		const { error } = await this.client.auth.signInWithPassword({ email, password });
		return error?.message;
	}

	async signOut(): Promise<void> {
		await this.client?.auth.signOut();
	}

	accessToken(): string | undefined {
		return this.session?.access_token;
	}

	private set(session: Session | null): void {
		this.session = session;
		this.user.set(session ? { name: session.user.email ?? 'Signed in' } : null);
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
export const signedIn: CanActivateFn = (_route, state) => {
	if (inject(AuthService).user()) {
		return true;
	}
	return inject(Router).createUrlTree(['/sign-in'], { queryParams: { returnTo: state.url } });
};

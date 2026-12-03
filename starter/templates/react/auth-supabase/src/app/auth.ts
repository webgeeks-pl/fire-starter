import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { type LoaderFunctionArgs, redirect } from 'react-router';
import { appConfig } from './config';

export interface SignedInUser {
	name: string;
}

const listeners = new Set<() => void>();
let client: SupabaseClient | undefined;
let session: Session | null = null;
let user: SignedInUser | null = null;

/**
 * Signs users in with the Supabase project in /config.json (see docs/auth.md). supabase-js keeps the session in
 * localStorage and refreshes the access token itself. Until the project is set up, the app runs signed out.
 */
export async function initAuth(): Promise<void> {
	const { url, publishableKey } = appConfig().supabase;
	if (!url || !publishableKey) {
		return;
	}
	client = createClient(url, publishableKey);
	const { data } = await client.auth.getSession();
	set(data.session);
	client.auth.onAuthStateChange((_event, next) => set(next));
}

export function isConnected(): boolean {
	return client !== undefined;
}

/** Returns the error to show, or nothing when it worked. */
export async function signInWithPassword(email: string, password: string): Promise<string | undefined> {
	if (!client) {
		return "Supabase isn't connected yet: see docs/auth.md.";
	}
	const { error } = await client.auth.signInWithPassword({ email, password });
	return error?.message;
}

export async function signOut(): Promise<void> {
	await client?.auth.signOut();
}

export function accessToken(): string | undefined {
	return session?.access_token;
}

/** The signed-in user, or null; components re-render when it changes. */
export function useUser(): SignedInUser | null {
	return useSyncExternalStore(subscribe, () => user);
}

/** Route loader for pages that change data: signed-out users sign in first and come back to the same page. */
export function requireSignIn({ request }: LoaderFunctionArgs): null {
	if (user) {
		return null;
	}
	const url = new URL(request.url);
	throw redirect(`/sign-in?returnTo=${encodeURIComponent(url.pathname + url.search)}`);
}

function set(next: Session | null): void {
	session = next;
	user = next ? { name: next.user.email ?? 'Signed in' } : null;
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

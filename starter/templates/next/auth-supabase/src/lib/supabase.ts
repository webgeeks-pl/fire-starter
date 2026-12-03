import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export const supabaseUrl = process.env['SUPABASE_URL'] ?? '';
export const supabaseKey = process.env['SUPABASE_PUBLISHABLE_KEY'] ?? '';

/** Whether the Supabase project is set up yet (see docs/auth.md); until then the site runs signed out. */
export const supabaseConnected = Boolean(supabaseUrl && supabaseKey);

/** Supabase for server components, server actions and route handlers, with the session in cookies. */
export async function supabase() {
	const store = await cookies();
	return createServerClient(supabaseUrl, supabaseKey, {
		cookies: {
			getAll: () => store.getAll(),
			setAll(list) {
				try {
					for (const { name, value, options } of list) {
						store.set(name, value, options);
					}
				} catch {
					// Server components can't set cookies; proxy.ts keeps the session fresh instead.
				}
			},
		},
	});
}

'use server';

import { redirect } from 'next/navigation';
import { safeReturnTo } from '@/lib/return-to';
import { supabase, supabaseConnected } from '@/lib/supabase';

export async function signIn(form: FormData): Promise<void> {
	const returnTo = safeReturnTo(form.get('returnTo'));
	const error = supabaseConnected
		? (
				await (
					await supabase()
				).auth.signInWithPassword({
					email: String(form.get('email')),
					password: String(form.get('password')),
				})
			).error?.message
		: "Supabase isn't connected yet: see docs/auth.md.";
	if (error) {
		redirect(`/sign-in?${new URLSearchParams({ returnTo, error }).toString()}`);
	}
	redirect(returnTo);
}

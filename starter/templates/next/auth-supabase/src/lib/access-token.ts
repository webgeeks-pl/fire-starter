import { supabase, supabaseConnected } from './supabase';

/** The signed-in user's access token for this request; the API verifies it against Supabase's keys. */
export async function accessToken(): Promise<string | undefined> {
	if (!supabaseConnected) {
		return undefined;
	}
	const { data } = await (await supabase()).auth.getSession();
	return data.session?.access_token;
}

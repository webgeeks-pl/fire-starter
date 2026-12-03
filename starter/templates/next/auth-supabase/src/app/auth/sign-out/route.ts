import { type NextRequest, NextResponse } from 'next/server';
import { supabase, supabaseConnected } from '@/lib/supabase';

/** POST only, so a link elsewhere can't sign someone out. */
export async function POST(request: NextRequest) {
	if (supabaseConnected) {
		await (await supabase()).auth.signOut();
	}
	return NextResponse.redirect(new URL('/', request.nextUrl.origin), 303);
}

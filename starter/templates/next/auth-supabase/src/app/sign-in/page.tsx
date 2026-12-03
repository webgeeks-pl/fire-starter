import { safeReturnTo } from '@/lib/return-to';
import { signIn } from './actions';

export default async function SignInPage({
	searchParams,
}: {
	searchParams: Promise<{ returnTo?: string; error?: string }>;
}) {
	const { returnTo, error } = await searchParams;
	return (
		<>
			<h1>Sign in</h1>
			<form action={signIn} style={{ display: 'grid', gap: '1rem', maxWidth: '24rem' }}>
				<input type="hidden" name="returnTo" value={safeReturnTo(returnTo)} />
				<label style={{ display: 'grid', gap: '0.25rem' }}>
					Email
					<input name="email" type="email" autoComplete="email" required />
				</label>
				<label style={{ display: 'grid', gap: '0.25rem' }}>
					Password
					<input name="password" type="password" autoComplete="current-password" required />
				</label>
				{error && <p role="alert">{error}</p>}
				<button type="submit" style={{ justifySelf: 'start' }}>
					Sign in
				</button>
			</form>
		</>
	);
}

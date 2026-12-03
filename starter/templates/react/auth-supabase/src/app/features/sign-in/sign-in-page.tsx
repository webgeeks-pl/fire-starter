import { type FormEvent, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { isConnected, signInWithPassword } from '../../auth';

export function SignInPage() {
	const navigate = useNavigate();
	const [params] = useSearchParams();
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		setBusy(true);
		const failed = await signInWithPassword(String(form.get('email')), String(form.get('password')));
		setBusy(false);
		setError(failed);
		if (!failed) {
			// Only paths within this app, so a crafted link can't send users elsewhere after signing in.
			const returnTo = params.get('returnTo') ?? '/';
			await navigate(returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/');
		}
	}

	return (
		<>
			<h1>Sign in</h1>
			{!isConnected() && (
				<p role="alert">
					Supabase isn't connected yet: see <code>docs/auth.md</code>.
				</p>
			)}
			<form onSubmit={submit} style={{ display: 'grid', gap: '1rem', maxWidth: '24rem' }}>
				<label style={{ display: 'grid', gap: '0.25rem' }}>
					Email
					<input name="email" type="email" autoComplete="email" required />
				</label>
				<label style={{ display: 'grid', gap: '0.25rem' }}>
					Password
					<input name="password" type="password" autoComplete="current-password" required />
				</label>
				{error && <p role="alert">{error}</p>}
				<button type="submit" disabled={busy} style={{ justifySelf: 'start' }}>
					Sign in
				</button>
			</form>
		</>
	);
}

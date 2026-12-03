import { Component, inject, input, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth';

@Component({
	selector: 'app-sign-in',
	imports: [FormField],
	template: `
		<h1>Sign in</h1>
		@if (!auth.connected) {
			<p role="alert">Supabase isn't connected yet: see <code>docs/auth.md</code>.</p>
		}
		<form (submit)="submit($event)">
			<label>
				Email
				<input type="email" autocomplete="email" [formField]="signInForm.email" />
			</label>
			<label>
				Password
				<input type="password" autocomplete="current-password" [formField]="signInForm.password" />
			</label>
			@if (error()) {
				<p role="alert">{{ error() }}</p>
			}
			<button type="submit" [disabled]="busy()">Sign in</button>
		</form>
	`,
	styles: `
		form { display: grid; gap: 1rem; max-width: 24rem; }
		label { display: grid; gap: 0.25rem; }
		input { padding: 0.5rem; border: 1px solid #d4d4d4; border-radius: 0.375rem; }
		button { justify-self: start; padding: 0.5rem 1rem; border: 0; border-radius: 0.375rem; background: #ea580c; color: white; }
	`,
})
export class SignIn {
	protected readonly auth = inject(AuthService);
	private readonly router = inject(Router);

	/** Where to go afterwards, from ?returnTo= (bound by withComponentInputBinding). */
	readonly returnTo = input<string>('/');

	protected readonly model = signal({ email: '', password: '' });
	protected readonly signInForm = form(this.model, (path) => {
		required(path.email);
		required(path.password);
	});
	protected readonly error = signal<string | undefined>(undefined);
	protected readonly busy = signal(false);

	protected async submit(event: Event): Promise<void> {
		event.preventDefault();
		this.busy.set(true);
		const { email, password } = this.model();
		const error = await this.auth.signInWithPassword(email, password);
		this.busy.set(false);
		this.error.set(error);
		if (!error) {
			// Only paths within this app, so a crafted link can't send users elsewhere after signing in.
			const returnTo = this.returnTo();
			await this.router.navigateByUrl(returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/');
		}
	}
}

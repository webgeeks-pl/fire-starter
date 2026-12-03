import type { Answers } from './model.ts';

/**
 * The sign-in settings a single-page app reads from /config.json. OIDC gets the local Keycloak's values, which also
 * work in CI; Supabase stays empty until someone connects a project (see the generated docs/auth.md).
 */
export function spaAuthConfig(answers: Answers): Record<string, unknown> {
	if (!answers.apps.some((app) => app.kind === 'backend')) {
		return {};
	}
	if (answers.auth === 'oidc') {
		return {
			auth: {
				authority: `http://localhost:8080/realms/${answers.name}`,
				clientId: `${answers.name}-web`,
			},
		};
	}
	if (answers.auth === 'supabase') {
		return { supabase: { url: '', publishableKey: '' } };
	}
	return {};
}

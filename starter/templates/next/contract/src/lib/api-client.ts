import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from '<%= contractPackage %>';

/** A response the API rejected. `problem` is its ProblemDetails body, with `errors` for validation failures. */
export class ApiError extends Error {
	readonly status: number;
	readonly problem: { title?: string; errors?: Record<string, string[]> };

	constructor(status: number, problem: ApiError['problem']) {
		super(problem.title ?? `The API answered ${status}.`);
		this.status = status;
		this.problem = problem;
	}
}

// Failed calls throw, so callers handle errors in one place instead of checking every result.
const throwOnError: Middleware = {
	async onResponse({ response }) {
		if (!response.ok) {
			const problem = (await response
				.clone()
				.json()
				.catch(() => ({}))) as ApiError['problem'];
			throw new ApiError(response.status, problem);
		}
		return undefined;
	},
};

/**
 * Calls the API with paths, bodies and responses checked against the generated contract, so a typo in a URL or a
 * changed DTO fails the build instead of failing at runtime. On the server it calls the API directly; in the browser
 * it calls /api on this site, which next.config.ts forwards to the API.
 */
export const api = createClient<paths>({
	baseUrl: typeof window === 'undefined' ? (process.env['API_URL'] ?? '<%= apiUrl %>') : '',
});
api.use(throwOnError);

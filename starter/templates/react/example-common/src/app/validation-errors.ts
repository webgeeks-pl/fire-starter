import { ApiError } from './api-client';

/**
 * The API's validation errors, keyed by field. The API keys them by JSON property name ("name", not "Name"), which
 * is what lets a form show each one next to its input. Anything other than a validation failure is rethrown.
 */
export function validationErrors(error: unknown): Record<string, string[]> {
	if (error instanceof ApiError && error.status === 400) {
		return error.problem.errors ?? {};
	}
	throw error;
}

import { HttpErrorResponse } from '@angular/common/http';
import type { FieldTree, TreeValidationResult } from '@angular/forms/signals';

/**
 * Puts the API's validation errors next to the matching form fields. The API keys errors by JSON property name
 * ("name", not "Name"), which is what makes this lookup work.
 */
export function serverErrors<T>(error: unknown, fields: FieldTree<T>): TreeValidationResult {
	if (!(error instanceof HttpErrorResponse) || error.status !== 400) {
		throw error;
	}
	const problem = error.error as { errors?: Record<string, string[]> };
	const tree = fields as unknown as Record<string, FieldTree<unknown>>;
	return Object.entries(problem.errors ?? {}).flatMap(([key, messages]) =>
		messages.map((message) => ({ kind: 'server', message, fieldTree: tree[key] })),
	);
}

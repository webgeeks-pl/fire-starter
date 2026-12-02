const kebabPattern = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function validateProjectName(name: string): string | undefined {
	if (!name) {
		return 'Enter a name.';
	}
	if (!kebabPattern.test(name)) {
		return 'Use lowercase letters, digits and dashes, starting with a letter (e.g. my-app).';
	}
	if (name.length > 50) {
		return 'Keep it under 50 characters.';
	}
	return undefined;
}

export function validateAppName(name: string, taken: string[]): string | undefined {
	const problem = validateProjectName(name);
	if (problem) {
		return problem;
	}
	// These folders hold shared code and tooling, so an app can't live there.
	if (['libs', 'docs', 'node_modules', 'tools'].includes(name)) {
		return `"${name}" is reserved for shared folders.`;
	}
	if (taken.includes(name)) {
		return `There's already an app called "${name}".`;
	}
	return undefined;
}

export function toPascalCase(name: string): string {
	return name
		.split('-')
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join('');
}

export function toSnakeCase(name: string): string {
	return name.replaceAll('-', '_');
}

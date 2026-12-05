import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export type Recipe = {
	group: string;
	name: string;
	doc: string;
	params?: string;
	deps?: string;
	workingDirectory?: string;
	confirm?: string;
	lines: string[];
	/**
	 * Lines for Windows, where lines then use "$@" for the arguments: \`{{ args }}\` splits a quoted "O nas" in two,
	 * and PowerShell has no "$@".
	 */
	windowsLines?: string[];
	/** With windowsLines: run them as a PowerShell script, where $args holds the arguments as given. */
	windowsScript?: boolean;
};

export type Command = {
	label: string;
	command: string;
	args: string[];
	cwd?: string;
	optional?: boolean;
};

export type Vars = Record<string, string>;

export type CheckKind = 'build' | 'test' | 'lint' | 'fmt' | 'fmtCheck';

// Everything is collected in memory first, so `--dry-run` and tests can inspect the result
// without touching the disk, and features can extend each other's files before anything is written.
export class Project {
	readonly files = new Map<string, string>();
	readonly jsonFiles = new Map<string, Record<string, unknown>>();
	readonly lineFiles = new Map<string, string[]>();
	readonly recipes: Recipe[] = [];
	readonly commands: Command[] = [];
	readonly executables = new Set<string>();
	readonly checks: Record<CheckKind, string[]> = {
		build: [],
		test: [],
		lint: [],
		fmt: [],
		fmtCheck: [],
	};

	markExecutable(path: string): void {
		this.executables.add(path);
	}

	addCheck(kind: CheckKind, line: string): void {
		this.checks[kind].push(line);
	}

	addFile(path: string, content: string): void {
		if (this.files.has(path)) {
			throw new Error(`Two features both write ${path}.`);
		}
		this.files.set(path, content);
	}

	mergeJson(path: string, value: Record<string, unknown>): void {
		const current = this.jsonFiles.get(path) ?? {};
		this.jsonFiles.set(path, deepMerge(current, value));
	}

	addLines(path: string, lines: string[]): void {
		const current = this.lineFiles.get(path) ?? [];
		this.lineFiles.set(path, [...current, ...lines]);
	}

	addRecipe(recipe: Recipe): void {
		if (this.hasRecipe(recipe.name)) {
			// just refuses a justfile that defines a recipe twice.
			throw new Error(`Two features define the recipe ${recipe.name}`);
		}
		this.recipes.push(recipe);
	}

	/** The plain name for the first app, then e.g. shadcn-admin: apps of one kind each get their own. */
	recipeNameFor(name: string, app: string): string {
		return this.hasRecipe(name) ? `${name}-${app}` : name;
	}

	hasRecipe(name: string): boolean {
		return this.recipes.some((recipe) => recipe.name === name);
	}

	/** Adds lines to a recipe, or creates it: for commands that cover every app, like test-e2e. */
	extendRecipe(recipe: Recipe): void {
		const existing = this.recipes.find((candidate) => candidate.name === recipe.name);
		if (existing) {
			existing.lines.push(...recipe.lines);
		} else {
			this.recipes.push(recipe);
		}
	}

	addCommand(command: Command): void {
		this.commands.push(command);
	}

	copyTemplate(templateDir: string, destination: string, vars: Vars): void {
		for (const source of listFiles(templateDir)) {
			const target = join(destination, renderPath(relative(templateDir, source), vars));
			this.addFile(normalize(target), render(readFileSync(source, 'utf8'), vars, source));
		}
	}

	render(): Map<string, string> {
		const output = new Map(this.files);
		for (const [path, value] of this.jsonFiles) {
			output.set(path, `${JSON.stringify(value, null, '\t')}\n`);
		}
		for (const [path, lines] of this.lineFiles) {
			output.set(path, `${lines.join('\n')}\n`);
		}
		return new Map([...output].sort(([a], [b]) => a.localeCompare(b)));
	}
}

const placeholder = /<%=\s*(\w+)\s*%>/g;

export function render(text: string, vars: Vars, source = 'template'): string {
	return text.replace(placeholder, (_, key: string) => {
		const value = vars[key];
		if (value === undefined) {
			throw new Error(`${source} uses <%= ${key} %>, which isn't defined.`);
		}
		return value;
	});
}

function renderPath(path: string, vars: Vars): string {
	const withVars = path.replace(/__(\w+)__/g, (_, key: string) => {
		const value = vars[key];
		if (value === undefined) {
			throw new Error(`Template path ${path} uses __${key}__, which isn't defined.`);
		}
		return value;
	});
	// npm drops dotfiles like .gitignore from published packages, so templates store them as _dot_name.
	return withVars.replace(/(^|\/)_dot_/g, '$1.');
}

function normalize(path: string): string {
	return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

function listFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((entry) => {
		const full = join(dir, entry);
		return statSync(full).isDirectory() ? listFiles(full) : [full];
	});
}

function deepMerge(
	target: Record<string, unknown>,
	source: Record<string, unknown>,
): Record<string, unknown> {
	const result: Record<string, unknown> = { ...target };
	for (const [key, value] of Object.entries(source)) {
		const existing = result[key];
		if (isPlainObject(existing) && isPlainObject(value)) {
			result[key] = deepMerge(existing, value);
		} else if (Array.isArray(existing) && Array.isArray(value)) {
			result[key] = [...existing, ...value];
		} else {
			result[key] = value;
		}
	}
	return result;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

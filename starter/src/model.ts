export type Content = 'example' | 'clean';

export type AngularOptions = {
	styling: 'tailwind' | 'css' | 'scss';
	uiLibrary: 'none';
	rendering: 'spa';
	i18n: 'none';
};

// shadcn/ui is built on Tailwind, so it's only offered with Tailwind.
export type ReactOptions = {
	styling: 'tailwind' | 'css';
	uiLibrary: 'shadcn' | 'none';
};

export type AspnetOptions = {
	apiStyle: 'controllers' | 'minimal';
	apiUi: 'scalar' | 'swagger';
};

export type AngularApp = {
	kind: 'frontend';
	framework: 'angular';
	name: string;
	options: AngularOptions;
};

export type ReactApp = {
	kind: 'frontend';
	framework: 'react';
	name: string;
	options: ReactOptions;
};

export type NextApp = {
	kind: 'frontend';
	framework: 'next';
	name: string;
	options: ReactOptions;
};

export type FrontendApp = AngularApp | ReactApp | NextApp;

export type AspnetApp = {
	kind: 'backend';
	framework: 'aspnet';
	name: string;
	options: AspnetOptions;
};

export type App = FrontendApp | AspnetApp;
export type FrameworkId = App['framework'];
export type AppKind = App['kind'];

export type Database = 'postgres';

export type Extras = {
	tests: boolean;
	hooks: boolean;
	ci: boolean;
	vscode: boolean;
	ai: boolean;
};

export type Answers = {
	name: string;
	content: Content;
	apps: App[];
	databases: Database[];
	auth: 'none';
	extras: Extras;
	packageManager: 'pnpm';
	branches: string[];
	github: {
		create: boolean;
		owner?: string;
		collaborators: string[];
	};
	secrets: {
		repoUrl?: string;
	};
};

export const defaultBranches = ['dev', 'staging', 'production'];

export const defaultExtras: Extras = {
	tests: true,
	hooks: true,
	ci: true,
	vscode: true,
	ai: true,
};

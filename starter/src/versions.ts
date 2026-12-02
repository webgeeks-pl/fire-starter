// Pinned here, in one place, so a starter release always generates the same, tested combination.
// Bump them together and let CI build every template before releasing.

export const dotnet = {
	targetFramework: 'net10.0',
	sdk: '10.0.100',
	aspnet: '10.0.15',
	efCore: '10.0.15',
	npgsqlEf: '10.0.4',
	fluentValidation: '12.2.0',
	mapperly: '4.3.1',
	scalar: '3.4.1',
	swaggerUi: '11.0.1',
	testSdk: '18.12.0',
	xunit: '4.0.3',
	xunitRunner: '4.0.1',
	testcontainers: '4.17.0',
} as const;

export const node = {
	pnpm: '10.33.0',
	angular: '^22.3.0',
	angularCli: '^22.3.0',
	angularEslint: '22.8.0',
	typescript: '~6.0.3',
	typescriptEslint: '8.74.0',
	eslint: '^10.16.0',
	eslintJs: '^10.0.1',
	rxjs: '~7.8.0',
	tslib: '^2.8.0',
	tailwind: '^4.3.5',
	postcss: '^8.5.6',
	prettier: '^3.10.1',
	prettierTailwind: '^0.8.1',
	vitest: '^5.1.2',
	jsdom: '^31.0.1',
	playwright: '^1.65.2',
	openapiTypescript: '7.13.0',
	sass: '^1.108.2',
	react: '^19.3.1',
	reactTypes: '^19.3.3',
	reactDomTypes: '^19.3.0',
	reactRouter: '^8.5.3',
	tanstackQuery: '^5.108.4',
	openapiFetch: '^0.17.0',
	vite: '^8.4.1',
	vitePluginReact: '^6.3.1',
	tailwindVite: '^4.3.5',
	eslintReactHooks: '^7.1.1',
	eslintReactRefresh: '^0.5.8',
	eslintJsxA11y: '^6.10.2',
	globals: '^17.15.0',
	testingLibraryReact: '^16.3.3',
	testingLibraryDom: '^10.4.1',
	testingLibraryJestDom: '^8.0.0',
	clsx: '^2.1.1',
	tailwindMerge: '^3.7.3',
	cva: '^0.7.1',
	radixUi: '^1.8.1',
	lucideReact: '^1.86.0',
	twAnimateCss: '^1.4.0',
	next: '^16.5.0',
	nextEslint: '^16.5.0',
	nodeTypes: '^24.0.0',
} as const;

export const images = {
	postgres: 'postgres:18',
} as const;

// Where ./geek downloads its binary from. Public on purpose: every generated repository fetches it.
export const geek = {
	version: '0.1.1',
	release: 'webgeeks-pl/fire-starter',
} as const;

// Pinned here, in one place, so a starter release always generates the same, tested combination.
// Bump them together and let CI build every template before releasing.

export const dotnet = {
	targetFramework: 'net10.0',
	sdk: '10.0.100',
	aspnet: '10.0.15',
	efCore: '10.0.15',
	npgsqlEf: '10.0.4',
	// SQL Server and SQLite providers ship with EF Core itself, so they share its version.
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
	pnpm: '12.26.0',
	spartanBrain: '1.11.2',
	spartanCli: '1.11.2',
	cn: '^0.5.2',
	yarn: '4.19.0',
	bun: '1.4.5',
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
	oidcClientTs: '^3.5.0',
	reactOidcContext: '^3.3.1',
	supabaseJs: '^2.120.0',
	supabaseSsr: '^0.12.7',
	openidClient: '^6.9.1',
	jose: '^6.2.19',
	astro: '^7.4.14',
	astroCheck: '^0.9.12',
	astroReact: '^7.1.9',
	eslintAstro: '^3.2.3',
	prettierAstro: '^1.1.2',
	daisyui: '^5.8.3',
	tailwindTypography: '^0.5.20',
	sanity: '^6.27.0',
	sanityAstro: '^4.1.1',
	sanityClient: '^8.17.0',
	portableTextToHtml: '^6.0.0',
	styledComponents: '^6.7.0',
	reactIs: '^19.3.1',
	reactIsTypes: '^19.3.0',
} as const;

export const images = {
	postgres: 'postgres:18',
	sqlserver: 'mcr.microsoft.com/mssql/server:2025-latest',
	redis: 'redis:8',
	keycloak: 'quay.io/keycloak/keycloak:26.8.2',
	// Deploying: the API is built with the SDK and runs on the much smaller runtime image.
	dotnetSdk: 'mcr.microsoft.com/dotnet/sdk:10.0-noble',
	dotnetRuntime: 'mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra',
	traefik: 'traefik:v3.8',
	alpine: 'alpine:3.24',
	// Frontends on a server: built with Node, served by Caddy.
	node: 'node:24-slim',
	caddy: 'caddy:2.11-alpine',
	// WordPress, locally: the same PHP for the site and WP-CLI.
	wordpress: 'wordpress:7.1-php8.4-apache',
	wordpressCli: 'wordpress:cli-3-php8.4',
	mariadb: 'mariadb:11.8',
	composer: 'composer:2.11',
} as const;

export const php = {
	/** The oldest the theme and plugin must run on: shared hosting moves slowly. */
	minimum: '8.2',
	wordpress: '7.0',
	wpcs: '^3.4.1',
	phpcompatibilityWp: '^2.1.8',
	phpcsInstaller: '^1.2.1',
	wordpressScripts: '^37.3.0',
} as const;

// Frontends on Vercel or Cloudflare are deployed with their CLIs, run through the package manager without installing.
export const deployTools = {
	vercel: '68.5.0',
	wrangler: '4.170.0',
	cloudflareCompatibilityDate: '2026-12-01',
} as const;

// Where ./geek downloads its binary from. Public on purpose: every generated repository fetches it.
export const geek = {
	version: '0.6.3',
	release: 'webgeeks-pl/fire-starter',
} as const;

// The skills new projects choose from. Public, but over SSH, so geek skills add pushes with the key people already
// use for GitHub; starter.json can point elsewhere, or turn skills off with an empty repoUrl.
export const teamSkills = 'git@github.com:webgeeks-pl/team-skills.git';

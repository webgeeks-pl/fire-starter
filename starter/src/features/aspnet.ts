import { randomUUID } from 'node:crypto';
import type { Context } from '../context.ts';
import { type AspnetApp, deploys } from '../model.ts';
import { toPascalCase } from '../naming.ts';
import { dotnet, images } from '../versions.ts';

export function aspnet(ctx: Context): void {
	if (!ctx.hasCsharp) {
		return;
	}

	addSolutionFiles(ctx);
	for (const app of ctx.backends) {
		addApi(ctx, app);
		if (ctx.answers.extras.tests) {
			addTests(ctx, app);
		}
	}
}

function addSolutionFiles(ctx: Context): void {
	const { project, csharp, answers } = ctx;
	const projects = ctx.backends.flatMap((app) => [
		`		<Project Path="${csharp.projectDir(app)}/${csharp.projectName(app)}.csproj" />`,
		...(answers.extras.tests
			? [`		<Project Path="${csharp.testsDir(app)}/${csharp.testsName(app)}.csproj" />`]
			: []),
	]);
	project.addFile(
		csharp.solution,
		['<Solution>', '	<Folder Name="/apps/">', ...projects, '	</Folder>', '</Solution>', ''].join(
			'\n',
		),
	);

	project.addFile(
		'Directory.Build.props',
		`<Project>
	<PropertyGroup>
		<TargetFramework>${dotnet.targetFramework}</TargetFramework>
		<Nullable>enable</Nullable>
		<ImplicitUsings>enable</ImplicitUsings>
		<LangVersion>latest</LangVersion>
		<!-- Style rules from .editorconfig show up while typing, not only when CI runs dotnet format. -->
		<EnforceCodeStyleInBuild>true</EnforceCodeStyleInBuild>
	</PropertyGroup>
</Project>
`,
	);

	project.mergeJson('global.json', {
		sdk: { version: dotnet.sdk, rollForward: 'latestFeature' },
		// .NET 10's dotnet test only runs xUnit v3 through the new Testing Platform, and only after this opt-in.
		test: { runner: 'Microsoft.Testing.Platform' },
	});

	if (ctx.hasDatabase) {
		project.mergeJson('.config/dotnet-tools.json', {
			version: 1,
			isRoot: true,
			tools: {
				'dotnet-ef': {
					version: dotnet.efCore,
					commands: ['dotnet-ef'],
					rollForward: false,
				},
			},
		});
	}

	project.addLines('.gitignore', [
		'',
		'# .NET',
		'bin/',
		'obj/',
		'*.user',
		'.vs/',
		'TestResults/',
		...(ctx.sql === 'sqlite'
			? ['', '# Local SQLite databases', '*.db', '*.db-shm', '*.db-wal']
			: []),
	]);
	project.addCheck('build', `dotnet build ${csharp.solution}`);
	project.addCheck('fmt', `dotnet format ${csharp.solution}${migrationExcludes(ctx)}`);
	project.addCheck(
		'fmtCheck',
		`dotnet format ${csharp.solution} --verify-no-changes${migrationExcludes(ctx)}`,
	);
	if (ctx.answers.extras.tests) {
		project.addCheck('test', `dotnet test --solution ${csharp.solution}`);
	}
	project.addCommand({
		label: 'Restoring .NET packages',
		command: 'dotnet',
		args: ['restore', csharp.solution],
	});
	if (ctx.hasDatabase) {
		project.addCommand({
			label: 'Restoring .NET tools',
			command: 'dotnet',
			args: ['tool', 'restore'],
		});
	}
}

function developmentSettings(ctx: Context): Record<string, unknown> {
	const settings: Record<string, unknown> = {
		Logging: { LogLevel: { Default: 'Information', 'Microsoft.AspNetCore': 'Warning' } },
	};
	if (ctx.auth === 'oidc') {
		// The Keycloak in compose.yaml; production sets these to the real provider (see docs/auth.md).
		settings['Auth'] = {
			Authority: `http://localhost:8080/realms/${ctx.answers.name}`,
			Audience: `${ctx.answers.name}-api`,
		};
	}
	return settings;
}

function authServices(ctx: Context): string[] {
	if (ctx.auth === 'oidc') {
		return [
			'',
			'// Accepts access tokens from the identity provider in "Auth" (Keycloak locally; see docs/auth.md).',
			'builder.Services.AddAuthentication().AddJwtBearer(options => {',
			'	builder.Configuration.Bind("Auth", options);',
			'	options.MapInboundClaims = false;',
			'	// Keycloak runs on plain http locally; anywhere else the provider must use https.',
			'	options.RequireHttpsMetadata = !builder.Environment.IsDevelopment();',
			'});',
			'builder.Services.AddAuthorization();',
		];
	}
	if (ctx.auth === 'supabase') {
		return [
			'',
			'// Accepts access tokens from the Supabase project in "Supabase:Url" (see docs/auth.md).',
			'var supabaseUrl = builder.Configuration["Supabase:Url"];',
			'builder.Services.AddAuthentication().AddJwtBearer(options => {',
			'	options.MapInboundClaims = false;',
			'	if (string.IsNullOrEmpty(supabaseUrl)) {',
			'		return;',
			'	}',
			'	var issuer = $"{supabaseUrl.TrimEnd(\'/\')}/auth/v1";',
			'	options.TokenValidationParameters.ValidIssuer = issuer;',
			'	options.TokenValidationParameters.ValidAudience = "authenticated";',
			'	options.ConfigurationManager = new ConfigurationManager<OpenIdConnectConfiguration>(',
			'		$"{issuer}/.well-known/jwks.json", new SupabaseKeys(), new HttpDocumentRetriever());',
			'});',
			'builder.Services.AddAuthorization();',
		];
	}
	return [];
}

const providerPackage = {
	postgres: packageRef('Npgsql.EntityFrameworkCore.PostgreSQL', dotnet.npgsqlEf),
	sqlserver: packageRef('Microsoft.EntityFrameworkCore.SqlServer', dotnet.efCore),
	sqlite: packageRef('Microsoft.EntityFrameworkCore.Sqlite', dotnet.efCore),
};

function migrationExcludes(ctx: Context): string {
	if (!ctx.hasDatabase) {
		return '';
	}
	return ctx.backends
		.map((app) => ` --exclude ${ctx.csharp.projectDir(app)}/Migrations`)
		.join('');
}

function appVars(ctx: Context, app: AspnetApp): Record<string, string> {
	const auth = ctx.auth !== 'none';
	const namespace = ctx.csharp.projectName(app);
	return {
		...ctx.vars,
		apiNamespace: namespace,
		testsNamespace: `${namespace}.Tests`,
		apiPort: String(ctx.ports.get(app.name)),
		dbImage: ctx.sql === 'sqlserver' ? images.sqlserver : images.postgres,
		// Reading products stays open; changing them needs a signed-in user.
		writeAuth: auth ? '.RequireAuthorization()' : '',
		authorize: auth ? ', Authorize' : '',
		testAuth: auth ? '\n\t\tbuilder.ConfigureTestServices(TestAuthentication.Add);' : '',
		testClient: auth ? 'CreateSignedInClient' : 'CreateClient',
	};
}

function addApi(ctx: Context, app: AspnetApp): void {
	const { project, answers } = ctx;
	const dir = ctx.csharp.projectDir(app);
	const vars = appVars(ctx, app);
	const example = answers.content === 'example' && ctx.hasDatabase;

	project.copyTemplate(ctx.template('aspnet/project'), dir, vars);
	project.mergeJson(`${dir}/appsettings.Development.json`, developmentSettings(ctx));
	if (ctx.auth === 'supabase') {
		project.copyTemplate(ctx.template('aspnet/supabase'), dir, vars);
	}
	if (ctx.hasDatabase) {
		project.addFile(`${dir}/AppDbContext.cs`, dbContext(vars['apiNamespace']!, example));
	}
	if (example) {
		project.copyTemplate(ctx.template('aspnet/example'), dir, vars);
		project.copyTemplate(
			ctx.template(
				`aspnet/example-${app.options.apiStyle === 'controllers' ? 'controllers' : 'minimal'}`,
			),
			dir,
			vars,
		);
	}

	project.addFile(`${dir}/${ctx.csharp.projectName(app)}.csproj`, csproj(ctx, app));
	project.addFile(`${dir}/Program.cs`, program(ctx, app, example));

	project.addRecipe({
		group: 'run',
		name: app.name,
		doc: `Run only ${app.name}, with hot reload`,
		workingDirectory: dir,
		lines: ['dotnet watch run --launch-profile http'],
	});

	if (ctx.hasDatabase) {
		addMigrationRecipes(ctx, dir);
		if (example) {
			project.addCommand({
				label: 'Creating the first database migration',
				command: 'dotnet',
				args: ['ef', 'migrations', 'add', 'Initial', '--project', dir],
			});
		}
	}
}

function dbContext(ns: string, example: boolean): string {
	if (!example) {
		return `using Microsoft.EntityFrameworkCore;

namespace ${ns};

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options);
`;
	}
	return `using Microsoft.EntityFrameworkCore;
using ${ns}.Products;

namespace ${ns};

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options) {
	public DbSet<Product> Products => Set<Product>();
}
`;
}

function addMigrationRecipes(ctx: Context, dir: string): void {
	const { project } = ctx;
	if (project.recipes.some((recipe) => recipe.name === 'migration-add')) {
		return;
	}
	project.addRecipe({
		group: 'migrations',
		name: 'migration-add',
		params: 'name',
		doc: 'Add a migration, e.g. just migration-add AddOrders',
		lines: [
			`./geek check migration-name {{ name }}`,
			`dotnet ef migrations add {{ name }} --project ${dir}`,
		],
	});
	project.addRecipe({
		group: 'migrations',
		name: 'migration-remove',
		doc: "Remove the last migration (only if it hasn't been pushed)",
		lines: [`dotnet ef migrations remove --project ${dir}`],
	});
	project.addRecipe({
		group: 'migrations',
		name: 'migrations',
		doc: 'List migrations and which are applied locally',
		lines: [`dotnet ef migrations list --project ${dir}`],
	});
	project.addRecipe({
		group: 'migrations',
		name: 'ef',
		params: '*args',
		doc: 'Run any dotnet-ef command, e.g. just ef dbcontext info',
		lines: [`dotnet ef {{ args }} --project ${dir}`],
	});
}

function packageRef(name: string, version: string, privateAssets = false): string {
	if (!privateAssets) {
		return `		<PackageReference Include="${name}" Version="${version}" />`;
	}
	return `		<PackageReference Include="${name}" Version="${version}">
			<PrivateAssets>all</PrivateAssets>
			<IncludeAssets>runtime; build; native; contentfiles; analyzers; buildtransitive</IncludeAssets>
		</PackageReference>`;
}

function csproj(ctx: Context, app: AspnetApp): string {
	const uiPackage =
		app.options.apiUi === 'swagger'
			? packageRef('Swashbuckle.AspNetCore.SwaggerUI', dotnet.swaggerUi)
			: packageRef('Scalar.AspNetCore', dotnet.scalar);

	const packages = [
		packageRef('FluentValidation.DependencyInjectionExtensions', dotnet.fluentValidation),
		packageRef('Microsoft.AspNetCore.OpenApi', dotnet.aspnet),
		packageRef('Riok.Mapperly', dotnet.mapperly),
		uiPackage,
	];
	if (ctx.hasDatabase) {
		packages.push(
			packageRef('Microsoft.EntityFrameworkCore.Design', dotnet.efCore, true),
			packageRef(
				'Microsoft.Extensions.Diagnostics.HealthChecks.EntityFrameworkCore',
				dotnet.aspnet,
			),
			providerPackage[ctx.sql!],
		);
	}
	if (ctx.hasRedis) {
		packages.push(packageRef('Microsoft.Extensions.Caching.StackExchangeRedis', dotnet.aspnet));
	}
	if (ctx.auth !== 'none') {
		packages.push(packageRef('Microsoft.AspNetCore.Authentication.JwtBearer', dotnet.aspnet));
	}
	if (ctx.contract) {
		packages.push(
			packageRef('Microsoft.Extensions.ApiDescription.Server', dotnet.aspnet, true),
		);
	}
	packages.sort();

	const contract = ctx.contract
		? `
	<!--
		Every build writes the OpenAPI document into libs/api-client, where the TypeScript types are generated from it.
		Skipped when that folder is missing, e.g. in a Docker build whose context is only this app.
	-->
	<PropertyGroup>
		<ContractDir>$([MSBuild]::NormalizeDirectory('$(MSBuildProjectDirectory)', '..', '..', '..', '..', 'libs', 'api-client'))</ContractDir>
		<OpenApiGenerateDocuments Condition="!Exists('$(ContractDir)')">false</OpenApiGenerateDocuments>
		<OpenApiDocumentsDirectory>$(ContractDir)</OpenApiDocumentsDirectory>
		<OpenApiGenerateDocumentsOptions>--file-name openapi</OpenApiGenerateDocumentsOptions>
	</PropertyGroup>
`
		: '';

	return `<Project Sdk="Microsoft.NET.Sdk.Web">

	<PropertyGroup>
		<UserSecretsId>${randomUUID()}</UserSecretsId>
	</PropertyGroup>
${contract}${ctx.auth !== 'none' ? '\n\t<ItemGroup>\n\t\t<Using Include="Microsoft.AspNetCore.Authorization" />\n\t</ItemGroup>\n' : ''}
	<ItemGroup>
${packages.join('\n')}
	</ItemGroup>

</Project>
`;
}

function program(ctx: Context, app: AspnetApp, example: boolean): string {
	const ns = ctx.csharp.projectName(app);
	const db = ctx.hasDatabase;
	const useProvider = { postgres: 'UseNpgsql', sqlserver: 'UseSqlServer', sqlite: 'UseSqlite' }[
		ctx.sql ?? 'postgres'
	];
	const controllers = app.options.apiStyle === 'controllers';
	const scalar = app.options.apiUi === 'scalar';

	const usings = [
		'using FluentValidation;',
		db && 'using Microsoft.EntityFrameworkCore;',
		db && `using ${ns};`,
		`using ${ns}.Common;`,
		example && `using ${ns}.Products;`,
		ctx.auth === 'supabase' && 'using Microsoft.IdentityModel.Protocols;',
		ctx.auth === 'supabase' && 'using Microsoft.IdentityModel.Protocols.OpenIdConnect;',
		scalar && 'using Scalar.AspNetCore;',
	]
		.filter((line): line is string => Boolean(line))
		.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));

	const lines: string[] = [
		...usings,
		'',
		'var builder = WebApplication.CreateBuilder(args);',
		'',
	];
	if (deploys(ctx.answers)) {
		lines.push(
			`// Deployments hand the API its secrets from team-secrets as this file (deploy/compose.yaml). The environment`,
			'// variables they also set, like the connection to a database next to it, come after it and win.',
			`builder.Configuration.AddJsonFile("/run/secrets/${app.name}", optional: true);`,
			'builder.Configuration.AddEnvironmentVariables();',
			'',
		);
	}

	if (db) {
		lines.push(
			"// Builds generate the OpenAPI file by running this program without secrets, so a missing value can't fail here.",
			'var connectionString = builder.Configuration.GetConnectionString("Default");',
			'builder.Services.AddDbContext<AppDbContext>(options => {',
			'	if (connectionString is null) {',
			`		options.${useProvider}();`,
			'	} else {',
			`		options.${useProvider}(connectionString);`,
			'	}',
			'});',
			'builder.Services.AddHealthChecks().AddDbContextCheck<AppDbContext>();',
		);
	} else {
		lines.push('builder.Services.AddHealthChecks();');
	}
	if (ctx.hasRedis) {
		lines.push(
			'',
			'// Without Redis (builds that generate the OpenAPI file, tests) the cache lives in memory, so nothing fails.',
			'var redis = builder.Configuration.GetConnectionString("Redis");',
			'if (string.IsNullOrEmpty(redis)) {',
			'	builder.Services.AddDistributedMemoryCache();',
			'} else {',
			'	builder.Services.AddStackExchangeRedisCache(options => options.Configuration = redis);',
			'}',
		);
	}

	lines.push(...authServices(ctx));
	lines.push(
		'',
		'builder.Services.AddExceptionHandler<GlobalExceptionHandler>();',
		'builder.Services.AddProblemDetails();',
		'',
		'ApiContract.ConfigureValidation();',
		'builder.Services.AddValidatorsFromAssemblyContaining<Program>();',
		'',
	);

	if (example) {
		lines.push(
			'builder.Services.AddScoped<IProductService, ProductService>();',
			'builder.Services.AddSingleton<ProductMapper>();',
			'',
		);
	}

	if (controllers) {
		lines.push(
			'builder.Services.AddControllers()',
			'	.AddJsonOptions(options => ApiContract.ConfigureJson(options.JsonSerializerOptions));',
		);
	}
	lines.push(
		'builder.Services.ConfigureHttpJsonOptions(options => ApiContract.ConfigureJson(options.SerializerOptions));',
		'builder.Services.AddOpenApi(ApiContract.ConfigureOpenApi);',
		'',
		'var app = builder.Build();',
		'',
	);

	lines.push('app.UseExceptionHandler();', '', 'if (app.Environment.IsDevelopment()) {');
	if (db) {
		lines.push(
			'	if (string.IsNullOrEmpty(connectionString)) {',
			'		throw new InvalidOperationException(',
			'			"Connection string \'Default\' is missing. Run `just secrets-sync`, or see docs/secrets.md.");',
			'	}',
			'',
			'	// Saves a manual step locally. Production applies migrations explicitly while deploying, never on startup.',
			'	using (var scope = app.Services.CreateScope()) {',
			'		scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.Migrate();',
			'	}',
			'',
		);
	}
	lines.push('	app.MapOpenApi();');
	lines.push(
		scalar
			? '	app.MapScalarApiReference();'
			: `	app.UseSwaggerUI(options => options.SwaggerEndpoint("/openapi/v1.json", "${toPascalCase(app.name)} v1"));`,
	);
	lines.push(
		'}',
		'',
		'// The API only answers with JSON: nothing in it should be sniffed into a page, framed or run. Development leaves',
		'// the policy out, for the API reference page above. See docs/deploy.md.',
		'app.Use(async (context, next) => {',
		'	var headers = context.Response.Headers;',
		'	headers.XContentTypeOptions = "nosniff";',
		'	headers.XFrameOptions = "DENY";',
		'	headers["Referrer-Policy"] = "no-referrer";',
		'	if (!app.Environment.IsDevelopment()) {',
		"		headers.ContentSecurityPolicy = \"default-src 'none'; frame-ancestors 'none'\";",
		'	}',
		'	await next();',
		'});',
		'',
	);

	if (ctx.auth !== 'none') {
		lines.push('app.UseAuthentication();', 'app.UseAuthorization();', '');
	}
	if (controllers) {
		lines.push('app.MapControllers();');
	} else if (example) {
		lines.push('app.MapProductEndpoints();');
	}
	lines.push(
		'app.MapHealthChecks("/health");',
		'',
		'app.Run();',
		'',
		"// Lets the tests' WebApplicationFactory<Program> reach the top-level entry point.",
		'public partial class Program;',
		'',
	);
	return lines.join('\n');
}

function addTests(ctx: Context, app: AspnetApp): void {
	const { project } = ctx;
	const dir = ctx.csharp.testsDir(app);
	const vars = appVars(ctx, app);

	project.copyTemplate(ctx.template('aspnet/tests'), dir, vars);
	project.copyTemplate(
		ctx.template(ctx.sql ? `aspnet/tests-db-${ctx.sql}` : 'aspnet/tests-nodb'),
		dir,
		vars,
	);
	if (ctx.answers.content === 'example' && ctx.hasDatabase) {
		project.copyTemplate(ctx.template('aspnet/tests-example'), dir, vars);
	}
	if (ctx.auth !== 'none') {
		project.copyTemplate(ctx.template('aspnet/tests-auth'), dir, vars);
		if (ctx.answers.content === 'example' && ctx.hasDatabase) {
			project.copyTemplate(ctx.template('aspnet/tests-auth-example'), dir, vars);
		}
	}

	const packages = [
		packageRef('Microsoft.AspNetCore.Mvc.Testing', dotnet.aspnet),
		packageRef('Microsoft.NET.Test.Sdk', dotnet.testSdk),
		packageRef('xunit.runner.visualstudio', dotnet.xunitRunner),
		packageRef('xunit.v3', dotnet.xunit),
	];
	if (ctx.hasDatabase) {
		const container = {
			postgres: 'Testcontainers.PostgreSql',
			sqlserver: 'Testcontainers.MsSql',
			sqlite: undefined,
		}[ctx.sql!];
		if (container) {
			packages.push(packageRef(container, dotnet.testcontainers));
		}
	}
	packages.sort();

	project.addFile(
		`${dir}/${ctx.csharp.testsName(app)}.csproj`,
		`<Project Sdk="Microsoft.NET.Sdk">

	<PropertyGroup>
		<OutputType>Exe</OutputType>
		<IsPackable>false</IsPackable>
	</PropertyGroup>

	<ItemGroup>
${packages.join('\n')}
	</ItemGroup>

	<ItemGroup>
		<Using Include="Xunit" />${ctx.auth !== 'none' ? '\n\t\t<Using Include="Microsoft.AspNetCore.TestHost" />' : ''}
	</ItemGroup>

	<ItemGroup>
		<ProjectReference Include="../../src/${ctx.csharp.projectName(app)}/${ctx.csharp.projectName(app)}.csproj" />
	</ItemGroup>

</Project>
`,
	);
}

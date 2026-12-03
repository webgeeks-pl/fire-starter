using DotNet.Testcontainers.Builders;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Testcontainers.MsSql;

namespace <%= testsNamespace %>;

/// <summary>
/// Runs the real API against a throwaway database with the same image as compose.yaml, so tests see the same
/// behaviour as local development. One container is shared by the whole run because starting it is the slow part.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime {
	private readonly MsSqlContainer _db = new MsSqlBuilder("<%= dbImage %>").Build();

	public async ValueTask InitializeAsync() {
		try {
			await _db.StartAsync();
		} catch (DockerUnavailableException) {
			throw new InvalidOperationException("Docker isn't running. Start Docker and run the tests again.");
		}
	}

	public override async ValueTask DisposeAsync() {
		await base.DisposeAsync();
		await _db.DisposeAsync();
		GC.SuppressFinalize(this);
	}

	protected override void ConfigureWebHost(IWebHostBuilder builder) {
		builder.UseEnvironment("Development");<%= testAuth %>
		// UseSetting, not ConfigureAppConfiguration: Program.cs reads the connection string before Build().
		// The container's connection string points at master; the API's migrations create their own database.
		var connectionString = new SqlConnectionStringBuilder(_db.GetConnectionString()) { InitialCatalog = "api_tests" };
		builder.UseSetting("ConnectionStrings:Default", connectionString.ConnectionString);
	}
}

[CollectionDefinition(Name)]
public class ApiCollection : ICollectionFixture<ApiFactory> {
	public const string Name = "Api";
}

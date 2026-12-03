using DotNet.Testcontainers.Builders;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Testcontainers.PostgreSql;

namespace <%= testsNamespace %>;

/// <summary>
/// Runs the real API against a throwaway database with the same image as compose.yaml, so tests see the same
/// behaviour as local development. One container is shared by the whole run because starting it is the slow part.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime {
	private readonly PostgreSqlContainer _db = new PostgreSqlBuilder("<%= dbImage %>").Build();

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
		builder.UseSetting("ConnectionStrings:Default", _db.GetConnectionString());
	}
}

[CollectionDefinition(Name)]
public class ApiCollection : ICollectionFixture<ApiFactory> {
	public const string Name = "Api";
}

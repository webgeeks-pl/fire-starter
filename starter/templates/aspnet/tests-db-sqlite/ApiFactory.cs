using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace <%= testsNamespace %>;

/// <summary>
/// Runs the real API against a throwaway SQLite file, so tests use the same database engine as local development.
/// One file is shared by the whole run; it is deleted afterwards.
/// </summary>
public class ApiFactory : WebApplicationFactory<Program>, IAsyncLifetime {
	private readonly string _file = Path.Combine(Path.GetTempPath(), $"api-tests-{Guid.NewGuid():N}.db");

	public ValueTask InitializeAsync() => ValueTask.CompletedTask;

	public override async ValueTask DisposeAsync() {
		await base.DisposeAsync();
		// SQLite keeps pooled connections open, which would block deleting the file on Windows.
		Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
		File.Delete(_file);
		GC.SuppressFinalize(this);
	}

	protected override void ConfigureWebHost(IWebHostBuilder builder) {
		builder.UseEnvironment("Development");<%= testAuth %>
		// UseSetting, not ConfigureAppConfiguration: Program.cs reads the connection string before Build().
		builder.UseSetting("ConnectionStrings:Default", $"Data Source={_file}");
	}
}

[CollectionDefinition(Name)]
public class ApiCollection : ICollectionFixture<ApiFactory> {
	public const string Name = "Api";
}

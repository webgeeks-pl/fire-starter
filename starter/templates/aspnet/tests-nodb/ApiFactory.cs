using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;

namespace <%= testsNamespace %>;

public class ApiFactory : WebApplicationFactory<Program> {
	protected override void ConfigureWebHost(IWebHostBuilder builder) {
		builder.UseEnvironment("Development");<%= testAuth %>
	}
}

[CollectionDefinition(Name)]
public class ApiCollection : ICollectionFixture<ApiFactory> {
	public const string Name = "Api";
}

using System.Net;

namespace <%= testsNamespace %>;

[Collection(ApiCollection.Name)]
public class HealthTests(ApiFactory factory) {
	[Fact]
	public async Task Health_ReturnsHealthy() {
		var client = factory.CreateClient();

		var response = await client.GetAsync("/health", TestContext.Current.CancellationToken);

		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
		Assert.Equal("Healthy", await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
	}
}

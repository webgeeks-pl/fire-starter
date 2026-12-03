using System.Net;
using System.Net.Http.Json;
using <%= apiNamespace %>.Products;

namespace <%= testsNamespace %>;

[Collection(ApiCollection.Name)]
public class AuthTests(ApiFactory factory) {
	private readonly HttpClient _anonymous = factory.CreateClient();
	private static CancellationToken Token => TestContext.Current.CancellationToken;

	[Fact]
	public async Task Reading_IsOpenToEveryone() {
		var response = await _anonymous.GetAsync("/api/products", Token);

		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
	}

	[Fact]
	public async Task Changing_NeedsASignedInUser() {
		var response = await _anonymous.PostAsJsonAsync("/api/products", new CreateProductRequest("Mug", 12.5m), Token);

		Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
	}
}

using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Mvc;
using <%= apiNamespace %>.Products;

namespace <%= testsNamespace %>;

[Collection(ApiCollection.Name)]
public class ProductsTests(ApiFactory factory) {
	private readonly HttpClient _client = factory.<%= testClient %>();
	private static CancellationToken Token => TestContext.Current.CancellationToken;

	private async Task<ProductResponse> CreateAsync(string name = "Widget", decimal price = 5m) {
		var response = await _client.PostAsJsonAsync("/api/products", new CreateProductRequest(name, price), Token);
		response.EnsureSuccessStatusCode();
		return (await response.Content.ReadFromJsonAsync<ProductResponse>(Token))!;
	}

	[Fact]
	public async Task Create_ThenGet_ReturnsTheProduct() {
		var created = await CreateAsync("Mug", 12.5m);

		var fetched = await _client.GetFromJsonAsync<ProductResponse>($"/api/products/{created.Id}", Token);

		Assert.Equal(created, fetched);
	}

	[Fact]
	public async Task Patch_ChangesOnlyTheGivenProperties() {
		var created = await CreateAsync("Lamp", 30m);

		var response = await _client.PatchAsJsonAsync($"/api/products/{created.Id}", new { price = 25m }, Token);
		var fetched = await _client.GetFromJsonAsync<ProductResponse>($"/api/products/{created.Id}", Token);

		Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
		Assert.Equal(new ProductResponse(created.Id, "Lamp", 25m), fetched);
	}

	[Fact]
	public async Task Delete_RemovesTheProduct() {
		var created = await CreateAsync();

		await _client.DeleteAsync($"/api/products/{created.Id}", Token);
		var response = await _client.GetAsync($"/api/products/{created.Id}", Token);

		Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
	}

	[Fact]
	public async Task Create_InvalidBody_ReturnsErrorsKeyedByJsonName() {
		var response = await _client.PostAsJsonAsync("/api/products", new { name = "", price = 5 }, Token);
		var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Token);

		Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
		Assert.Equal(["name"], problem!.Errors.Keys);
	}

	[Fact]
	public async Task Get_UnknownId_Returns404() {
		var response = await _client.GetAsync("/api/products/999999", Token);

		Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
	}
}

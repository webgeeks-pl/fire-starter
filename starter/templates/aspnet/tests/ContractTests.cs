using System.Net;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using <%= apiNamespace %>.Common;

namespace <%= testsNamespace %>;

/// <summary>
/// The API must reject anything its OpenAPI document (and the TypeScript generated from it) forbids.
/// See <%= apiNamespace %>/Common/ApiContract.cs.
/// </summary>
[Collection(ApiCollection.Name)]
public class ContractTests(ApiFactory factory) {
	private record Probe(string Name, int Count, string? Note = null);

	private static JsonSerializerOptions StrictOptions() {
		var options = new JsonSerializerOptions(JsonSerializerDefaults.Web);
		ApiContract.ConfigureJson(options);
		return options;
	}

	[Fact]
	public void AppJsonOptions_UseTheContractSettings() {
		var json = factory.Services.GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>();

		Assert.True(json.Value.SerializerOptions.RespectNullableAnnotations);
		Assert.True(json.Value.SerializerOptions.RespectRequiredConstructorParameters);
	}

	[Theory]
	[InlineData("""{ "name": "Widget", "count": "5" }""")]
	[InlineData("""{ "name": "Widget" }""")]
	[InlineData("""{ "name": null, "count": 5 }""")]
	public void Body_TheTypesForbid_IsRejected(string json) {
		Assert.Throws<JsonException>(() => JsonSerializer.Deserialize<Probe>(json, StrictOptions()));
	}

	[Theory]
	[InlineData("""{ "name": "Widget", "count": 5 }""")]
	[InlineData("""{ "name": "Widget", "count": 5, "note": null }""")]
	public void Body_TheTypesAllow_IsAccepted(string json) {
		Assert.NotNull(JsonSerializer.Deserialize<Probe>(json, StrictOptions()));
	}

	[Fact]
	public async Task OpenApiDocument_IsServedInDevelopment() {
		var response = await factory.CreateClient()
			.GetAsync("/openapi/v1.json", TestContext.Current.CancellationToken);

		Assert.Equal(HttpStatusCode.OK, response.StatusCode);
	}
}

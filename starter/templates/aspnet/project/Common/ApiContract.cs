using System.Text.Json;
using System.Text.Json.Serialization;
using FluentValidation;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace <%= apiNamespace %>.Common;

/// <summary>
/// Makes the API accept exactly what its OpenAPI document (and the TypeScript types generated from it) says.
/// Without these settings the document promises one thing and the server quietly accepts another.
/// See docs/api-contract.md.
/// </summary>
public static class ApiContract {
	private const string JsonMediaType = "application/json";

	// Applied to both MVC and minimal-API options: controllers serialize with one, the OpenAPI generator reads the
	// other, and they must agree.
	public static void ConfigureJson(JsonSerializerOptions json) {
		// Otherwise the document says every number may also be a string.
		json.NumberHandling = JsonNumberHandling.Strict;
		json.RespectNullableAnnotations = true;
		json.RespectRequiredConstructorParameters = true;
		// Names instead of numbers turn enums into string unions in TypeScript.
		json.Converters.Add(new JsonStringEnumConverter());
	}

	// The client shows errors next to the field it knows as "name", not the C# property "Name".
	public static void ConfigureValidation() {
		ValidatorOptions.Global.PropertyNameResolver = (_, member, _) =>
			member is null ? null : JsonNamingPolicy.CamelCase.ConvertName(member.Name);
	}

	public static void ConfigureOpenApi(OpenApiOptions options) {
		options.AddDocumentTransformer((document, _, _) => {
			KeepOnlyJsonContent(document);
			return Task.CompletedTask;
		});
	}

	// MVC also advertises text/plain and text/json. Clients only speak JSON, and the extra media types turn every
	// generated body type into a union of identical types.
	private static void KeepOnlyJsonContent(OpenApiDocument document) {
		var operations = document.Paths.Values
			.Where(path => path.Operations is not null)
			.SelectMany(path => path.Operations!.Values);
		foreach (var operation in operations) {
			KeepOnlyJson(operation.RequestBody?.Content);
			if (operation.Responses is null) {
				continue;
			}

			foreach (var response in operation.Responses.Values) {
				KeepOnlyJson(response.Content);
			}
		}
	}

	private static void KeepOnlyJson(IDictionary<string, OpenApiMediaType>? content) {
		if (content is null || !content.ContainsKey(JsonMediaType)) {
			return;
		}

		foreach (var mediaType in content.Keys.Where(key => key != JsonMediaType).ToList()) {
			content.Remove(mediaType);
		}
	}
}

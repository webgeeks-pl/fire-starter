using FluentValidation;
using Microsoft.AspNetCore.Http.HttpResults;

namespace <%= apiNamespace %>.Products;

public static class ProductEndpoints {
	public static void MapProductEndpoints(this IEndpointRouteBuilder app) {
		var group = app.MapGroup("/api/products").WithTags("Products");

		group.MapGet("/", List);
		group.MapGet("/{id:int}", Get).WithName("GetProduct").ProducesProblem(StatusCodes.Status404NotFound);
		group.MapPost("/", Create)<%= writeAuth %>;
		group.MapPut("/{id:int}", Update).ProducesProblem(StatusCodes.Status404NotFound)<%= writeAuth %>;
		group.MapPatch("/{id:int}", Patch).ProducesProblem(StatusCodes.Status404NotFound)<%= writeAuth %>;
		group.MapDelete("/{id:int}", Delete).ProducesProblem(StatusCodes.Status404NotFound)<%= writeAuth %>;
	}

	private static async Task<Ok<List<ProductResponse>>> List(IProductService products,
		CancellationToken cancellationToken) {
		return TypedResults.Ok(await products.ListAsync(cancellationToken));
	}

	private static async Task<Ok<ProductResponse>> Get(int id, IProductService products,
		CancellationToken cancellationToken) {
		return TypedResults.Ok(await products.GetAsync(id, cancellationToken));
	}

	private static async Task<Results<CreatedAtRoute<ProductResponse>, ValidationProblem>> Create(
		CreateProductRequest request, IValidator<CreateProductRequest> validator, IProductService products,
		CancellationToken cancellationToken) {
		var validation = await validator.ValidateAsync(request, cancellationToken);
		if (!validation.IsValid) {
			return TypedResults.ValidationProblem(validation.ToDictionary());
		}

		var created = await products.CreateAsync(request, cancellationToken);
		return TypedResults.CreatedAtRoute(created, "GetProduct", new { id = created.Id });
	}

	private static async Task<Results<NoContent, ValidationProblem>> Update(int id, UpdateProductRequest request,
		IValidator<UpdateProductRequest> validator, IProductService products, CancellationToken cancellationToken) {
		var validation = await validator.ValidateAsync(request, cancellationToken);
		if (!validation.IsValid) {
			return TypedResults.ValidationProblem(validation.ToDictionary());
		}

		await products.UpdateAsync(id, request, cancellationToken);
		return TypedResults.NoContent();
	}

	private static async Task<Results<NoContent, ValidationProblem>> Patch(int id, PatchProductRequest request,
		IValidator<PatchProductRequest> validator, IProductService products, CancellationToken cancellationToken) {
		var validation = await validator.ValidateAsync(request, cancellationToken);
		if (!validation.IsValid) {
			return TypedResults.ValidationProblem(validation.ToDictionary());
		}

		await products.PatchAsync(id, request, cancellationToken);
		return TypedResults.NoContent();
	}

	private static async Task<NoContent> Delete(int id, IProductService products, CancellationToken cancellationToken) {
		await products.DeleteAsync(id, cancellationToken);
		return TypedResults.NoContent();
	}
}

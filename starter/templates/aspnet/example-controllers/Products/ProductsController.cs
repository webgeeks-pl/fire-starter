using FluentValidation;
using Microsoft.AspNetCore.Mvc;

namespace <%= apiNamespace %>.Products;

[ApiController]
[Route("api/products")]
public class ProductsController(IProductService products) : ControllerBase {
	[HttpGet]
	public async Task<ActionResult<List<ProductResponse>>> List(CancellationToken cancellationToken) {
		return await products.ListAsync(cancellationToken);
	}

	[HttpGet("{id:int}")]
	[ProducesResponseType<ProductResponse>(StatusCodes.Status200OK)]
	[ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
	public async Task<ActionResult<ProductResponse>> Get(int id, CancellationToken cancellationToken) {
		return await products.GetAsync(id, cancellationToken);
	}

	[HttpPost<%= authorize %>]
	[ProducesResponseType<ProductResponse>(StatusCodes.Status201Created)]
	[ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
	public async Task<ActionResult<ProductResponse>> Create(CreateProductRequest request,
		[FromServices] IValidator<CreateProductRequest> validator, CancellationToken cancellationToken) {
		var validation = await validator.ValidateAsync(request, cancellationToken);
		if (!validation.IsValid) {
			return ValidationProblem(new ValidationProblemDetails(validation.ToDictionary()));
		}

		var created = await products.CreateAsync(request, cancellationToken);
		return CreatedAtAction(nameof(Get), new { id = created.Id }, created);
	}

	[HttpPut("{id:int}")<%= authorize %>]
	[ProducesResponseType(StatusCodes.Status204NoContent)]
	[ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
	[ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
	public async Task<ActionResult> Update(int id, UpdateProductRequest request,
		[FromServices] IValidator<UpdateProductRequest> validator, CancellationToken cancellationToken) {
		var validation = await validator.ValidateAsync(request, cancellationToken);
		if (!validation.IsValid) {
			return ValidationProblem(new ValidationProblemDetails(validation.ToDictionary()));
		}

		await products.UpdateAsync(id, request, cancellationToken);
		return NoContent();
	}

	[HttpPatch("{id:int}")<%= authorize %>]
	[ProducesResponseType(StatusCodes.Status204NoContent)]
	[ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
	[ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
	public async Task<ActionResult> Patch(int id, PatchProductRequest request,
		[FromServices] IValidator<PatchProductRequest> validator, CancellationToken cancellationToken) {
		var validation = await validator.ValidateAsync(request, cancellationToken);
		if (!validation.IsValid) {
			return ValidationProblem(new ValidationProblemDetails(validation.ToDictionary()));
		}

		await products.PatchAsync(id, request, cancellationToken);
		return NoContent();
	}

	[HttpDelete("{id:int}")<%= authorize %>]
	[ProducesResponseType(StatusCodes.Status204NoContent)]
	[ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
	public async Task<ActionResult> Delete(int id, CancellationToken cancellationToken) {
		await products.DeleteAsync(id, cancellationToken);
		return NoContent();
	}
}

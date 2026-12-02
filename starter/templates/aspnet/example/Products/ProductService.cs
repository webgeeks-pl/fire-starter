using Microsoft.EntityFrameworkCore;
using <%= apiNamespace %>.Common;

namespace <%= apiNamespace %>.Products;

public interface IProductService {
	Task<List<ProductResponse>> ListAsync(CancellationToken cancellationToken);
	Task<ProductResponse> GetAsync(int id, CancellationToken cancellationToken);
	Task<ProductResponse> CreateAsync(CreateProductRequest request, CancellationToken cancellationToken);
	Task UpdateAsync(int id, UpdateProductRequest request, CancellationToken cancellationToken);
	Task PatchAsync(int id, PatchProductRequest request, CancellationToken cancellationToken);
	Task DeleteAsync(int id, CancellationToken cancellationToken);
}

public class ProductService(AppDbContext db, ProductMapper mapper) : IProductService {
	public async Task<List<ProductResponse>> ListAsync(CancellationToken cancellationToken) {
		var products = await db.Products.AsNoTracking().OrderBy(p => p.Name).ToListAsync(cancellationToken);
		return products.Select(mapper.ToResponse).ToList();
	}

	public async Task<ProductResponse> GetAsync(int id, CancellationToken cancellationToken) {
		var product = await db.Products.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id, cancellationToken)
					  ?? throw NotFound(id);
		return mapper.ToResponse(product);
	}

	public async Task<ProductResponse> CreateAsync(CreateProductRequest request, CancellationToken cancellationToken) {
		var product = mapper.ToEntity(request);
		db.Products.Add(product);
		await db.SaveChangesAsync(cancellationToken);
		return mapper.ToResponse(product);
	}

	public async Task UpdateAsync(int id, UpdateProductRequest request, CancellationToken cancellationToken) {
		var product = await FindAsync(id, cancellationToken);
		mapper.Update(request, product);
		await db.SaveChangesAsync(cancellationToken);
	}

	public async Task PatchAsync(int id, PatchProductRequest request, CancellationToken cancellationToken) {
		var product = await FindAsync(id, cancellationToken);
		if (request.Name is not null) {
			product.Name = request.Name;
		}

		if (request.Price.HasValue) {
			product.Price = request.Price.Value;
		}

		await db.SaveChangesAsync(cancellationToken);
	}

	public async Task DeleteAsync(int id, CancellationToken cancellationToken) {
		var product = await FindAsync(id, cancellationToken);
		db.Products.Remove(product);
		await db.SaveChangesAsync(cancellationToken);
	}

	private async Task<Product> FindAsync(int id, CancellationToken cancellationToken) {
		return await db.Products.FirstOrDefaultAsync(p => p.Id == id, cancellationToken) ?? throw NotFound(id);
	}

	private static NotFoundException NotFound(int id) => new($"Product {id} was not found.");
}

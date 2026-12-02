using Riok.Mapperly.Abstractions;

namespace <%= apiNamespace %>.Products;

[Mapper]
public partial class ProductMapper {
	public partial ProductResponse ToResponse(Product product);

	[MapperIgnoreTarget(nameof(Product.Id))]
	public partial Product ToEntity(CreateProductRequest request);

	[MapperIgnoreTarget(nameof(Product.Id))]
	public partial void Update(UpdateProductRequest request, Product product);
}

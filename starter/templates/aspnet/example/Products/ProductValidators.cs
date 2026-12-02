using FluentValidation;

namespace <%= apiNamespace %>.Products;

public static class ProductValidators {
	public class Create : AbstractValidator<CreateProductRequest> {
		public Create() {
			RuleFor(x => x.Name).NotEmpty().MaximumLength(Product.NameMaxLength);
			RuleFor(x => x.Price).GreaterThan(0);
		}
	}

	public class Update : AbstractValidator<UpdateProductRequest> {
		public Update() {
			RuleFor(x => x.Name).NotEmpty().MaximumLength(Product.NameMaxLength);
			RuleFor(x => x.Price).GreaterThan(0);
		}
	}

	public class Patch : AbstractValidator<PatchProductRequest> {
		public Patch() {
			RuleFor(x => x.Name).NotEmpty().MaximumLength(Product.NameMaxLength).When(x => x.Name is not null);
			RuleFor(x => x.Price).GreaterThan(0).When(x => x.Price.HasValue);
		}
	}
}

using System.ComponentModel.DataAnnotations;

namespace <%= apiNamespace %>.Products;

public class Product {
	public const int NameMaxLength = 100;

	public int Id { get; init; }

	[MaxLength(NameMaxLength)]
	public string Name { get; set; } = string.Empty;

	public decimal Price { get; set; }
}

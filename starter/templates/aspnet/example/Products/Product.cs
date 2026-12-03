using System.ComponentModel.DataAnnotations;
using Microsoft.EntityFrameworkCore;

namespace <%= apiNamespace %>.Products;

public class Product {
	public const int NameMaxLength = 100;

	public int Id { get; init; }

	[MaxLength(NameMaxLength)]
	public string Name { get; set; } = string.Empty;

	// Explicit, because SQL Server otherwise guesses decimal(18,2) and warns about it.
	[Precision(10, 2)]
	public decimal Price { get; set; }
}

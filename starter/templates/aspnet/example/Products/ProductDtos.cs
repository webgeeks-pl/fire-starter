namespace <%= apiNamespace %>.Products;

public record CreateProductRequest(string Name, decimal Price);

public record UpdateProductRequest(string Name, decimal Price);

// Defaults make the properties optional in the generated TypeScript (`name?: string | null`).
public record PatchProductRequest(string? Name = null, decimal? Price = null);

public record ProductResponse(int Id, string Name, decimal Price);

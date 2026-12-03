---
name: add-api-resource
description: Add a REST resource (entity, DTOs, validation, service, endpoints, tests) to the ASP.NET API in <%= apiDir %>, following the feature-folder pattern. Use when asked to add an endpoint, entity, table or resource to the backend.
---

# Add an API resource

Each resource is one feature folder in `<%= apiDir %>/`. If `Products/` exists, it's the reference: **read it first**
and mirror it exactly. Below, `Order`/`Orders` stands for the new resource.

## Files in `<%= apiDir %>/Orders/`

| File | Contents |
|---|---|
| `Order.cs` | Entity. `public int Id { get; init; }`. String limits as constants (`public const int NameMaxLength = 100;`), used everywhere instead of repeating the number. |
| `OrderDtos.cs` | Records: `CreateOrderRequest`, `UpdateOrderRequest`, `PatchOrderRequest` (every property nullable **with `= null`**, so it's optional in TypeScript), `OrderResponse`. |
| `OrderMapper.cs` | `[Mapper] public partial class OrderMapper` (Mapperly): `ToResponse`, `ToEntity`, `Update`. |
| `OrderValidators.cs` | FluentValidation validators for Create, Update and Patch. Patch rules use `.When(x => x.Field is not null)`. |
| `OrderService.cs` | `IOrderService` + `OrderService(AppDbContext db, OrderMapper mapper)`. `AsNoTracking()` for reads. Throw `NotFoundException` for missing rows; never return null. |
| Endpoints | Same style as Products (controller or minimal API endpoints). Validate requests with the injected `IValidator<T>`. |
| `Orders.http` | Sample requests, including one 400 and one 404. |

## Wiring

- `AppDbContext.cs`: `public DbSet<Order> Orders => Set<Order>();`
- `Program.cs`: register the service (scoped) and mapper (singleton) next to the existing ones. Validators register themselves.

## Rules

- **Errors**: `Common/GlobalExceptionHandler.cs` turns `NotFoundException` into a 404. Don't catch exceptions in endpoints.
- **The contract**: DTOs become the TypeScript types in `libs/api-client` on build. Nullability and defaults matter:
  `string?` becomes `string | null`, a parameter with `= null` becomes optional. `Common/ApiContract.cs` enforces the rules.
- Add the table with the `ef-migration` skill.<%= authRule %>

## Tests

Add `<%= apiTestsDir %>/OrdersTests.cs`, mirroring the existing tests (`[Collection(ApiCollection.Name)]`, the
same database engine as local development). Cover create and get, a 400, a 404, update, patch and delete.

## Verify

```sh
dotnet build <%= apiDir %>              # also regenerates libs/api-client/openapi.json
dotnet test --solution <%= solution %> --filter-class '*OrdersTests'
```

Commit the C# change and the regenerated `libs/api-client` together.

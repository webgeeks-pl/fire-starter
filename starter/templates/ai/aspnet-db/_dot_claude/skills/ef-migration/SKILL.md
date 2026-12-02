---
name: ef-migration
description: Create, review, apply or remove EF Core migrations for the API in <%= apiDir %>. Use after changing an entity or AppDbContext, or when asked about migrations or the database schema.
---

# EF Core migrations

`dotnet-ef` is a local tool (`.config/dotnet-tools.json`); `just install` restores it. Never install it globally.

## Create

`just migration-add AddOrders`. The name must be PascalCase, saying what changes: `AddOrders`, `AddPriceToProduct`.
The project must build first.

## Review before finishing

Open `<%= apiDir %>/Migrations/<timestamp>_<Name>.cs` and check:

- `Up` does only what you meant. An unexpected `DropColumn` next to an `AddColumn` is usually a rename that EF read as
  drop and add: change it to `RenameColumn`, or the data is lost.
- String lengths match the entity's constants.
- `Down` reverses `Up`.

Tell the user about anything that deletes data.

## Apply

Locally, nothing to do: the API applies pending migrations when it starts in Development. `just migrations` lists them.

## Undo

- Not pushed yet: `just migration-remove`.
- **Already pushed: never edit or delete it.** Add a new migration that fixes things.

## Rules

- Never hand-edit `*.Designer.cs` or the model snapshot; they're generated.
- Commit the migration, its `.Designer.cs` and the snapshot together with the entity change.
- `28P01: password authentication failed` means the local database has an old password. `just db-reset` fixes it but
  **deletes local data**: ask first.

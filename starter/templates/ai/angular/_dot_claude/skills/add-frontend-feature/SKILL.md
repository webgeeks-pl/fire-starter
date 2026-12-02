---
name: add-frontend-feature
description: Add a page, component, form or API call to the Angular app in <%= webDir %>/ (lazy route, standalone component, signals, typed API client, tests). Use when asked to add anything to the frontend.
---

# Add a frontend feature

## Where things go

- `src/app/features/<feature>/`: the feature's components, one lazy route each in `src/app/app.routes.ts`.
- `src/app/core/`: app-wide singletons (API client, config). `src/app/shared/`: reusable components.
- Scaffold with `just ng generate component features/orders/order-list` or the Angular CLI MCP tools.

## How the code looks

- Standalone components (no `standalone: true`, it's the default), `inject()`, `input()`/`output()`, signals and
  `computed()`, native control flow (`@if`, `@for`). The app is zoneless: state that the template shows must be a signal.
- Data loading: `rxResource` with the `ApiClient`. Forms: Signal Forms (`form()`, `[formField]`).
- Accessibility is linted: every input has a label, every button a name.

## Talking to the API

- Always through `ApiClient` (`src/app/core/api-client.ts`): `api.get('/api/orders/{id}', { path: { id } })`.
  Paths, bodies and responses are checked against the contract, so a wrong URL fails the build.
- Types come from `<%= contractPackage %>`. **Never edit `libs/api-client/src/schema.ts` or `openapi.json`**:
  change the C# DTO and build the API, and the types follow.
- URLs are relative (`/api/...`). Locally `proxy.conf.json` forwards them to the API; there's no CORS.
- Settings: `AppConfigService` (see the `add-setting` skill). Nothing secret in the frontend; it all ships to browsers.

## Tests

Vitest via `ng test`. Put `<name>.spec.ts` next to the file. No `.only`/`fit` (the hook blocks them).

## Verify (cheapest first)

1. `cd <%= webDir %> && pnpm exec ng test --watch=false --include 'src/app/features/<feature>/**'`
2. `cd <%= webDir %> && pnpm exec ng lint`
3. `pnpm --filter <%= webDir %> build` when routes, config or types changed

---
name: add-frontend-feature
description: Add a page, component, form or API call to the React app in <%= webDir %>/ (lazy route, function components, TanStack Query, typed API client, tests). Use when asked to add anything to the frontend.
---

# Add a frontend feature

## Where things go

- `src/app/features/<feature>/`: the feature's pages and components. Each page is a lazy route in `src/app/app.tsx`,
  like the existing ones.
- `src/app/`: app-wide code (router, config, API client). `src/components/ui/`: shadcn/ui components, if the app has
  them; add more with `just shadcn add <name>`.
- File names in kebab-case (`order-list.tsx`), components in PascalCase (`OrderList`). Import from `src/` with `@/`.

## How the code looks

- Function components and hooks. Keep state as close to where it's used as possible; there's no global store.
- Data loading: `useQuery`; changes: `useMutation`, then `invalidateQueries` for what changed. Never fetch in
  `useEffect`.
- Forms: controlled inputs. Show the API's validation errors next to their fields with `validationErrors()`, like the
  products form.
- Accessibility is linted: every input has a label, every button a name.

## Talking to the API

- Always through `api` (`src/app/api-client.ts`): `api.GET('/api/orders/{id}', { params: { path: { id } } })`.
  Paths, bodies and responses are checked against the contract, so a wrong URL fails the build. Failed calls throw
  `ApiError`.
- Types come from `<%= contractPackage %>` (`components['schemas']['OrderResponse']`). **Never edit
  `libs/api-client/src/schema.ts` or `openapi.json`**: change the C# DTO and build the API, and the types follow.
- URLs are relative (`/api/...`). Locally Vite's proxy forwards them to the API; there's no CORS.
- Settings: `appConfig()` (see the `add-setting` skill). Nothing secret in the frontend; it all ships to browsers.

## Tests

Vitest with Testing Library. Put `<name>.test.tsx` next to the file and query by role or label, the way a user sees the
page. No `.only` (the hook blocks it).

## Verify (cheapest first)

1. `pnpm --filter <%= webDir %> test -- src/app/features/<feature>`
2. `pnpm --filter <%= webDir %> lint`
3. `pnpm --filter <%= webDir %> build` (runs the type checker, which the tests don't)

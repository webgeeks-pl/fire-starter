---
name: add-frontend-feature
description: Add a page, component, form or API call to the Next.js app in <%= webDir %>/ (App Router, server components, client forms, typed API client, tests). Use when asked to add anything to the frontend.
---

# Add a frontend feature

## Where things go

- `src/app/<route>/page.tsx`: one folder per route (App Router). Components only that route uses sit next to it.
- `src/lib/`: shared code (API client, helpers). `src/components/ui/`: shadcn/ui components, if the app has them; add
  more with `just shadcn add <name>`.
- File names in kebab-case (`order-list.tsx`), components in PascalCase (`OrderList`). Import from `src/` with `@/`.

## Server or client

- Pages are server components: they `await` data directly and ship no JavaScript for it. Keep them that way.
- Only what needs state, effects or event handlers gets `'use client'` at the top, and should be as small as possible
  (a form, a button), receiving data from the page as props.
- A page that shows data that changes needs `export const dynamic = 'force-dynamic'`, or the build will try to render
  it once, without the API.
- After a change, `router.refresh()` re-renders the server components so the page shows it.

## Talking to the API

- Always through `api` (`src/lib/api-client.ts`): `api.GET('/api/orders/{id}', { params: { path: { id } } })`.
  Paths, bodies and responses are checked against the contract, so a wrong URL fails the build. Failed calls throw
  `ApiError`; show validation errors next to their fields with `validationErrors()`.
- Types come from `<%= contractPackage %>` (`components['schemas']['OrderResponse']`). **Never edit
  `libs/api-client/src/schema.ts` or `openapi.json`**: change the C# DTO and build the API, and the types follow.
- On the server `api` calls the API directly (`API_URL`); in the browser it calls `/api`, which `next.config.ts`
  forwards. There's no CORS.

## Settings

Environment variables, listed in `.env.example` and written to `.env.local` by `just secrets-sync` (see the
`add-setting` skill). Only `NEXT_PUBLIC_*` names reach the browser: never give a secret that prefix.

## Tests

Vitest with Testing Library for client components and helpers: `<name>.test.tsx` next to the file, queries by role or
label. Async server components aren't unit-testable; cover those pages with Playwright. No `.only`.

## Verify (cheapest first)

1. `pnpm --filter <%= webDir %> test`
2. `pnpm --filter <%= webDir %> lint`
3. `pnpm --filter <%= webDir %> build` (type checks, and fails on server/client mistakes)

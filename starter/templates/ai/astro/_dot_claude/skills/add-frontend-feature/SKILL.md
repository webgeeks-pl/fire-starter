---
name: add-frontend-feature
description: Add a page, layout, component or content type to the Astro site in <%= webDir %>/ (file-based routes, content collections or the CMS, static output, tests). Use when asked to add anything to the website.
---

# Add to the website

## Where things go

- `src/pages/`: one file per route (`about.astro` is `/about/`). Dynamic routes use `[slug].astro` with
  `getStaticPaths()`: the site is static, every page is built ahead of time.
- `src/layouts/`: page shells. Every page uses `BaseLayout` with a `title` and `description`.
- `src/components/`: reusable `.astro` components. `src/lib/`: plain TypeScript helpers, tested with Vitest.
- Content: see `docs/web.md` for where this site's content lives (Markdown in `src/content/` with its schema in
  `src/content.config.ts`, or Sanity schemas in `src/sanity/schema/`).

## How the code looks

- `.astro` components render on the server at build time and ship no JavaScript. Keep it that way unless something
  truly needs interaction; then use a small `<script>` in the component.
- A new content field goes in three places: the schema (`content.config.ts` or the Sanity type), the CMS config
  (`public/admin/config.yml` or `.pages.yml` at the repo root, if the site uses one), and the page that shows it.
- Accessibility is linted: images need `alt`, links need text.

## Settings

Environment variables, listed in `.env.example` and written to `.env.local` by `just secrets-sync`. Only `PUBLIC_*`
names reach the browser.

## Verify (cheapest first)

1. `pnpm --filter <%= webDir %> test`
2. `pnpm --filter <%= webDir %> lint`
3. `pnpm --filter <%= webDir %> build` (type checks with `astro check`, then builds every page)

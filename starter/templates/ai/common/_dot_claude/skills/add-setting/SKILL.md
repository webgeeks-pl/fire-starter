---
name: add-setting
description: Add a configuration value or secret (API key, URL, feature flag) to an app, wired through team secrets, typed config and docs. Use when code needs a new setting, key, connection string or environment variable.
---

# Add a setting

Settings live in three places, and all three must agree:

1. **The value**: team secrets, per app and environment. `just secrets-edit <app>` opens the dev file for that app.
   Nested keys use `:` for .NET (`"Stripe:ApiKey"`) and plain names for frontends.
   Ask the user for real values; never invent or print them. Use a placeholder and tell them.
2. **The list of keys**: `.env.example` (Docker) or `<frontend>/public/config.example.json` (frontend).
   `geek secrets sync` warns teammates when their secrets miss a key listed there.
3. **The code**:
   - .NET: a settings record bound with `builder.Services.AddOptions<T>().BindConfiguration("Section").ValidateOnStart()`,
     so a missing value fails at startup, not on the first request.
   - Angular: add the field to `AppConfig` in `src/app/core/app-config.ts`.
   - React: add the field to `AppConfig` in `src/app/config.ts`.
   - Next.js: add the variable to `.env.example`; read it with `process.env` on the server only.
   - Astro: add the variable to `.env.example`; read it with `import.meta.env` (only `PUBLIC_*` reach the browser).

Anything in a frontend is public: everything in `config.json` ships to every browser. Secrets stay on the server.

Finish with `just secrets-sync` so your machine has the new value, and tell the user which teammates need to sync.

---
name: add-e2e-test
description: Add a Playwright end-to-end test for a user flow in <%= webDir %>/e2e. Use when asked for an end-to-end, browser or Playwright test, or to cover a whole flow across frontend and API.
---

# Add an end-to-end test

End-to-end tests cover whole user flows in a real browser against the real API. They're slow, so test **flows**
(sign up, place an order), not details a unit or API test already covers.

## Write

- One file per flow in `<%= webDir %>/e2e/`, named `<flow>.spec.ts`. Mirror the existing specs.
- Find elements the way a user does: `getByRole`, `getByLabel`, `getByText`. Avoid CSS selectors and test ids
  unless nothing else is stable. If a role query can't find something, the page probably has an accessibility gap: fix that.
- Use unique data (`` `Mug ${Date.now()}` ``), so tests don't depend on each other or on what's in the database.
- Never wait for time (`waitForTimeout`). `expect(...).toBeVisible()` and other web-first assertions wait by themselves.

## Run

`just test-e2e` starts the API and the frontend if they aren't running, and reuses them if they are (e.g. from `just dev`).
The database must be up: `just db-up`.

Debug a failure: `cd <%= webDir %> && <%= exec %>playwright test <file> --ui`.

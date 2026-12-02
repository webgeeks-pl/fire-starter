# 2. Own templates, not the frameworks' CLIs

2026-12-02 · Accepted

## Context

Calling `ng new` or `dotnet new` would track each framework's defaults for free, but their output changes with every
release, and needs patching afterwards to match the team's layout, style and tooling.

## Decision

The starter writes every file itself, from templates in this repository, with versions pinned in one place.

## Consequences

Generated projects are predictable and tested as a whole. The cost is keeping up with framework releases by hand:
each version bump is a deliberate change, checked by generating and building the variants.

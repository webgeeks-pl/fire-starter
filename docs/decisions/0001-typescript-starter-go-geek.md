# 1. The starter in TypeScript, geek in Go

2026-12-02 · Accepted

## Context

Two programs: the starter runs once per project, on a developer's machine that has Node by definition (it's
started with `pnpm create`). geek runs in every generated project, every day, on machines that might only have
.NET installed, and handles encryption.

## Decision

The starter is TypeScript: its templates are mostly TypeScript and JSON, and Node is a given. geek is Go: one
static binary per platform, sops and age built in as libraries, nothing to install. A checked-in launcher
downloads the pinned version into a per-user cache on first use.

## Consequences

Two languages to maintain. In return, a generated project needs no Node to handle secrets, and no system-wide
install of anything but the stack's own tools.

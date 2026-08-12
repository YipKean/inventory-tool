# ADR 0005: Cloudflare delivery through OpenNext

- Status: Accepted
- Date: 2026-08-12

## Context

The application uses Next.js App Router features and must deploy to Cloudflare Workers without maintaining a custom framework adapter.

## Decision

Package the application with `@opennextjs/cloudflare`, enable `nodejs_compat`, and keep the compatibility date current and explicit. Treat build and local preview as deterministic gates; deployment remains a separately authorized action.

## Consequences

Next.js features must remain within OpenNext's supported surface. Builds can be verified locally without credentials, while live provider behavior remains a credential-dependent readiness gate.

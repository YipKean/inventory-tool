# ADR 0008: Neon Auth and the operational web boundary

- Status: Accepted
- Date: 2026-08-12

## Context

Foundation routes must execute real application queries and commands when credentials exist, remain honest when providers are absent, and never introduce an authentication bypass or unclosed serverless database pool.

## Decision

Use the official `@neondatabase/auth/next/server` adapter for auth handling, email sign-in, sign-out, and session lookup. Convert only a session with an explicitly verified email to the external principal. Resolve application admission separately, then execute work only through principal- or actor-scoped callbacks. Create and close the runtime inside each operation.

Use shared server view models and thin Server Actions for Foundation routes. The URL shop ID is authoritative and resolves only through admitted organizations plus forced RLS. Missing provider configuration produces a setup state, never a mock user. `/foundation-preview` remains fixture-only.

## Consequences

Live credentials remain necessary for provider and deployment smoke tests, but configured routes have a real injectable path. Server Actions reuse caller-rendered posting identifiers across retries. Local setup preserves credentials and deterministic seed data enters only through scoped services.

# ADR 0001: Modular Next.js application

- Status: Accepted
- Date: 2026-08-12

## Context

Foundation needs one deployable web artifact while preserving domain boundaries that can be tested without Next.js or provider runtimes.

## Decision

Use one strict-TypeScript Next.js 16 App Router package. Organize each feature into domain, application, infrastructure, and UI layers. Keep routes and Server Actions as thin adapters, and keep provider/runtime concerns under explicit platform boundaries.

## Consequences

One package keeps delivery and type checking simple. Dependency direction must be enforced by review and tests until an automated boundary rule is justified. Domain code remains reusable and independently testable.

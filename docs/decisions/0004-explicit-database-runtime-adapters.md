# ADR 0004: Explicit local and Worker database adapters

- Status: Accepted
- Date: 2026-08-12

## Context

Local PostgreSQL integration uses Node sockets, while the Cloudflare Worker must use a compatible Neon serverless transport. An implicit runtime switch risks bundling `pg` into the Worker.

## Decision

Keep `pg` and Neon access in separate entry modules. Local scripts/tests may import the Node adapter. Worker application composition may import only the Neon adapter. Share Drizzle schema declarations and repository contracts, not connection pools.

## Consequences

Both adapters need contract testing. OpenNext bundle inspection is an acceptance check. Runtime selection is explicit and does not depend on dynamic environment branches inside a shared adapter.

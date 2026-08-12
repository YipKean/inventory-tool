# ADR 0007: Read-only costing and provider-gated UI

- Status: Accepted
- Date: 2026-08-12

## Context

Foundation needs useful costing and complete responsive surfaces before live Neon Auth credentials exist. A local demonstration must not become an authentication bypass or imply that browser mutations persisted.

## Decision

Keep scratch costing as an exact, read-only domain calculation behind an active-item, authoritative-shop query. Direct lines price converted use. Yield lines price converted source quantity and allocate it by the exact compatible output-used to output-yield ratio. RM0 is known, null weighted cost is incomplete, and an incomplete result exposes only its known subtotal. The application query performs no writes.

Keep durable UI text in the en-MY message catalog and exact decimal values as strings until the display formatter. Use repository-owned dark-first OKLCH tokens, persisted theme preference, 44-pixel controls, route-aware responsive navigation, visible focus, reduced-motion handling, and equivalent table/card record views.

Provider-less production routes render explicit setup states. The Foundation acceptance preview receives static view models, labels itself as a no-persistence fixture, and has no database or session adapter. Browser acceptance runs at 390×844, 820×1180, and 1440×900.

## Consequences

The calculator can answer transient operational questions without creating a saved recipe or preparation record. Local UI behavior remains testable without weakening invitation-only access. Live route data, mutations, Neon Auth, Neon database, and Cloudflare smoke tests remain separate credential-dependent gates.

# ADR 0002: Application authorization and forced RLS

- Status: Accepted
- Date: 2026-08-12

## Context

External identity claims cannot express the application's invitation, organization, role, and shop-assignment rules, and query-level filters alone are insufficient defense in depth.

## Decision

Use Neon Auth only for identity/session establishment. Store authorization state in application tables. Run every protected operation in one actor-scoped transaction under a restricted runtime role and force PostgreSQL row-level security on protected tables.

The implementation uses transaction-local external-subject/email settings during admission, followed by actor user, membership, organization, role, and assigned-shop settings after application membership validation. Owners reach every organization shop; managers and staff require assignments. A principal-scoped variant supports invitation acceptance before membership exists.

Production database adapters expose only the two scoped callback runners and lifecycle closure. Runtime update privileges are column-specific so identity linkage, tenant keys, invitation metadata, and record identifiers cannot be changed through the runtime role.

All current helper functions are invoker-security with fixed search paths. The accessible-shops view is explicitly `security_invoker`. No security-definer helper is required in Gate 2.

## Consequences

Authorization remains provider independent and consistently enforced. Integration tests must use the real runtime role. Migrations require a separate owner credential, and transaction-local actor setup becomes a mandatory repository entry boundary.

Raw invitation tokens exist only at creation and acceptance boundaries. PostgreSQL stores SHA-256 hashes, and acceptance binds the hash to the verified session email inside one transaction.

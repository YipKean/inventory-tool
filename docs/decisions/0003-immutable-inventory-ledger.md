# ADR 0003: Immutable inventory ledger and exact decimals

- Status: Accepted
- Date: 2026-08-12

## Context

Inventory quantities and costs need auditable history, deterministic replay, concurrency safety, and exact arithmetic.

## Decision

Represent inventory changes as append-only movements grouped by idempotent commands. Maintain balances as rebuildable projections in the same locked transaction. Use decimal strings at boundaries, `decimal.js` in calculations, and PostgreSQL `numeric` storage. Reject canonical conversions that cannot be represented exactly at the database scale; keep display conversions unrounded and exponent-free. Correct history with compensating movements.

Canonical request fingerprints use normalized decimal strings and stable stock-item order. Organization-scoped idempotency rows serialize duplicate submissions, while transaction advisory locks serialize every affected item in that same stable order. The immutable transaction and movement tables have no runtime mutation grants and retain defensive UPDATE/DELETE triggers.

Known positive value contributes to weighted average cost, including a valid zero value. Unknown value is stored as null and remains distinct from RM0. Outbound value is derived from current weighted value, Foundation posting cannot cross below zero, and an exhausted balance becomes quantity zero, value zero, and average cost null. Database checks enforce non-negative projections and valid inflow/outflow valuation shapes. Composite foreign keys prevent movements and completed idempotency records from disagreeing with their parent transaction. An invoker-security view replays quantity, value, average, and movement-count version from facts.

## Consequences

Posted facts cannot be edited for convenience. Posting paths require stable locking, unique idempotency keys, and audit writes. Projection replay becomes an integrity check, and unknown cost remains distinct from zero.

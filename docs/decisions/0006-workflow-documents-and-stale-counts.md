# ADR 0006: Workflow documents and stale-safe counts

- Status: Accepted
- Date: 2026-08-12

## Context

Receiving, cloning, and stocktakes need editable capture without weakening the append-only inventory ledger or allowing stale counts to overwrite newer stock.

## Decision

Keep receipt and stocktake documents as application-owned drafts. Their entered quantities, units, prices, expected balances, and versions remain exact database snapshots. Posting or finalization invokes the shared inventory posting service inside the same actor-scoped transaction and links the immutable result back to the document.

Posted receipts, finalized stocktakes, their lines, and clone provenance are database-trigger immutable. Cross-shop cloning creates a new shop-owned item in the existing family and records the source cost only as a suggestion. Positive opening stock requires separately confirmed cost input.

Full stocktake drafts must contain exactly every active item in the authoritative shop; archived items are excluded, and cycle drafts remain explicit subsets. Stocktake finalization acquires the ledger's stable item locks before validating every captured version. Any mismatch rolls back the whole command before document, idempotency, ledger, or audit effects. Generic inventory posting rejects an empty movement set. A narrowly typed stocktake-only posting entry records an all-zero count as one idempotent transaction and audit event with zero movements.

Stock state remains a derived invoker-security query over active catalog items. Archived items are excluded, and no notification rows are created.

## Consequences

Draft workflows remain correctable, while posted accounting stays replayable. Clones never synchronize after creation. Counts can require re-entry after concurrent receiving, and zero-variance completion remains auditable without fake inventory facts.

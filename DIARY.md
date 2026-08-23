# Project diary

## 2026-08-12 — Foundation Gate 1

- Established `PROJECT.md` as the canonical scope and constraints document.
- Recorded the modular architecture and Foundation domain invariants before application implementation.
- Selected a single-package Next.js application with explicit local PostgreSQL and Neon/Cloudflare runtime adapter boundaries.
- Kept TypeUI installation deferred until UI generation is requested; project-owned tokens and components remain authoritative.
- Initialized Git without creating a commit.
- Limited the first gate to documentation, tooling, application shell, database migration plumbing, and packaging configuration.

Verification evidence and any remaining limitations are reported at the end of the gate rather than treated as product certification.

## 2026-08-12 — Foundation Gate 2

- Added application-owned identity, organization, membership, shop, assignment, invitation, and audit schemas.
- Added composite organization foreign keys so cross-organization shop and invitation assignments fail structurally.
- Enabled and forced RLS on every protected table under a restricted runtime role.
- Implemented one-connection actor/principal transaction runners with transaction-local PostgreSQL context.
- Centralized the owner/manager/staff permission matrix and authoritative shop-ID checks.
- Implemented single-use, email-bound, seven-day invitation creation and atomic acceptance using stored SHA-256 hashes.
- Added the first-owner bootstrap CLI without bypassing invitation acceptance.
- Started pinned PostgreSQL 17.6 locally and verified the real runtime role through integration tests.
- Encapsulated both runtime adapters behind principal/actor transaction runners and removed raw database and connection-factory access from production adapter APIs.
- Replaced table-wide updates with explicit mutable-column grants and added real-runtime regression coverage for failed invitation rollback, same-backend context cleanup, overlapping actors, and identity/tenant linkage attacks.
- Retained the known Windows OpenNext symlink limitation from Gate 1; no repeated packaging attempt was made.

## 2026-08-12 — Foundation Gate 3

- Seeded immutable mass, volume, and count units with canonical base conversions.
- Added organization stock-item families and independent shop-owned catalog items with composite tenant, shop, family, dimension, and unit integrity.
- Added append-only inventory transactions and movements, exact weighted balances, explicit idempotency records, and an invoker-security replay view.
- Serialized duplicate and concurrent posting with canonical fingerprints, stable advisory locks, first-balance creation, versioned projection updates, and atomic audit writes.
- Added runtime-role coverage for catalog authorization, immutable keys and facts, exact numeric persistence, known-free and unknown cost, negative rollback, idempotency conflicts, concurrent inflows, and full replay equality.
- Applied the forward migration to the existing local database and a fresh verification database without using live provider credentials.
- Tightened canonical unit conversion to reject unrepresentable persistence values while preserving exact, exponent-free display conversions.
- Added database-enforced parent consistency, valuation-shape and non-negative projection constraints, with runtime and administrator attack coverage.
- Proved opposite-order multi-item concurrency, post-service outer rollback, and the corrected forward migration on a new clean verification database.

## 2026-08-12 — Foundation Gate 4

- Added exact pack-aware receipt drafts and immutable idempotent posting linked to the accepted inventory ledger.
- Added cross-shop clone provenance, explicit opening-cost confirmation, family uniqueness, and atomic rollback of failed openings.
- Added cycle/full stocktake drafts, captured balance versions, manager-only stable-lock finalization, zero-movement completion, and complete stale rejection.
- Tightened stocktake contracts so full drafts enumerate the exact active-shop catalog, only stocktake finalization may create a zero-movement transaction, and archived items are absent from stock status.
- Added an invoker-security stock-status view and query for negative, out, low, and ok states without persistent notifications.
- Verified runtime-role workflows, administrator immutability triggers, overlapping receipt/stocktake concurrency, and the forward migration on existing and clean local databases.
- Implemented exact direct and transient-yield scratch costing with active-shop reads, RM0/unknown semantics, the RM0.86 boba fixture, and database row-count proof of zero writes.

## 2026-08-12 — Foundation final correction

- Integrated the official Neon Auth Next server adapter, catch-all handler, verified-email principal mapping, sign-in/out, and invitation acceptance without middleware or a production bypass.
- Made the authenticated request boundary own and close one scoped runtime per operation.
- Added RLS-backed view models and thin Server Actions for approved Foundation routes while preserving truthful setup states and the fixture-only preview.
- Made local setup non-overwriting and added a deterministic, runtime-role, idempotent application seed.
- Added focused auth, request-boundary, setup, action-form, route-wiring, and seed regressions. Final execution remained subject to the environment's process-spawn permission.
- Replaced delivery-gate placeholders with translated responsive Foundation surfaces, a route-aware mobile/compact-desktop shell, persisted themes, accessible focus/dialog/form behavior, and a clearly labelled no-persistence acceptance harness.
- Verified 18 browser acceptance scenarios across 390×844, 820×1180, and 1440×900 after installing the project-pinned Playwright Chromium runtime.

## 2026-08-13 — Module delivery and code formatting

- Changed post-Foundation delivery to one complete vertical module followed by user review before the next module begins.
- Limited each initial module UI to the surface needed for behavioral testing; polished UI follows approval of the workflow and terminology.
- Adopted the shared ESLint conventions, including tab indentation and spaces inside parentheses.
- Assigned JavaScript and TypeScript formatting to ESLint so Prettier cannot remove the required parenthesis spacing.

## 2026-08-23 — Production batches

- Added one-output production drafts with exact entered-unit snapshots, active same-shop validation, unique inputs, and output/input separation.
- Added `produceStock` for owners and assigned managers or staff, with forced-RLS production tables, narrow runtime grants, composite references, and administrator-resistant posted immutability guards.
- Added the inventory ledger's narrow material-transfer posting path: organization idempotency is claimed first, all affected balances lock in stable order, exact weighted input value moves into actual output yield, and the complete batch posts atomically.
- Added production list, new, and detail routes, a dedicated structured Server Action, overview daily-work entry, current-cost review, dynamic touch-first input lines, and read-only posted detail without changing the five-item navigation.
- Added `/foundation-preview/production` as a labelled no-persistence fixture and verified its dynamic rows, estimate, errors, keyboard sequence, touch targets, and overflow at 390×844, 820×1180, and 1440×900.
- Fixed the local PostgreSQL init script's Windows checkout contract with an LF rule so clean containers create the restricted migration and runtime roles reliably.
- Applied the forward migration to a clean local database and verified production RLS, draft lifecycle, exact conservation and blending, shortage and unknown-cost rollback, concurrent retries, conflicts, and immutability through the runtime role.

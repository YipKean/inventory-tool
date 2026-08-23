# Architecture

## System context

Stock Tooling is a modular Next.js application deployed as a Cloudflare Worker. Neon Auth establishes identity, and PostgreSQL stores all authorization and inventory state. Browser requests enter thin App Router routes or Server Actions, which invoke application services inside an actor-scoped database transaction.

```text
Browser
  -> Next.js App Router / Server Actions
    -> application command or query
      -> withActorTransaction(actor, work)
        -> domain policy
        -> Drizzle repository on the scoped transaction
          -> PostgreSQL grants + forced RLS
```

The Worker imports only the Neon database adapter. Local scripts and integration tests may import the Node PostgreSQL adapter. Neither domain nor application modules receive an unrestricted connection pool.

## Module boundaries

Features live under `src/modules/<feature>/` with four layers:

- `domain`: entities, value objects, policies, and pure calculations;
- `application`: commands, queries, ports, authorization orchestration, and result mapping;
- `infrastructure`: repository and provider adapters owned by the feature; and
- `ui`: feature components and form/view models.

The feature set is identity, shops, catalog, inventory, receiving, stocktakes, production, and costing. Shared platform boundaries cover authentication, database runtimes, environment parsing, request results and IDs, and localization.

Dependencies point inward. Domain code has no Next.js, database-driver, or provider imports. Application code depends on domain code and declared ports. Infrastructure satisfies those ports. Routes and Server Actions translate framework input/output and remain thin.

## Identity and authorization

Neon Auth owns sign-in and session identity only. The application owns organizations, users, memberships, roles, shop assignments, and invitations.

Initial organization creation is a privileged local CLI workflow that creates a hashed, single-use owner invitation expiring after seven days. An authenticated identity without an accepted application invitation has no application access.

Every protected operation runs through `withActorTransaction()`:

1. acquire one connection;
2. begin a transaction;
3. validate the external principal against application membership;
4. set transaction-local actor and organization settings;
5. execute every repository call on the same transaction handle; and
6. commit or roll back before releasing the connection.

The transaction runner sets `app.external_subject` and `app.external_email` first, resolves the application user, then sets transaction-local actor user, membership, organization, role, and assigned-shop IDs. RLS consumes only those transaction-local values. Local and Neon runtime adapters expose only principal-scoped and actor-scoped callback runners plus `close`; their pools, raw connection factories, and unrestricted Drizzle handles remain private. The callback receives a `ScopedTransaction`, and local settings disappear on commit or rollback before the connection returns to the pool.

Invitation acceptance uses the same connection lifecycle through a principal-scoped transaction because the authenticated identity does not have a membership yet. The raw token is SHA-256 hashed before database lookup and is never persisted. RLS binds the hash to the verified session email. User creation, membership, optional assignments, invitation consumption, and audit insertion commit atomically.

The web boundary uses the official `@neondatabase/auth` Next server adapter with `NEON_AUTH_BASE_URL` and a signed session cookie secret. Session conversion requires a non-empty subject, email, and `emailVerified === true`. Each query or command creates a scoped runtime, resolves admission, executes principal/actor callbacks, and closes it in `finally`. There is no middleware dependency, cached database pool, or alternate production authentication path.

The migration role owns schema objects. The runtime role is `NOSUPERUSER`, `NOBYPASSRLS`, `NOINHERIT`, has explicit DML grants only, and is subject to forced RLS. Runtime updates use column grants: identity and tenant linkage keys are immutable, users can refresh only their own email snapshot, invitation consumption can update only acceptance fields, and owner-managed records expose only approved display, role, time-zone, archive, and timestamp columns. Protected views use invoker security. Security-definer helpers, if unavoidable, use a fixed search path and narrow execution grants.

Gate 2 uses no security-definer helpers. Its actor helper functions are invoker-security SQL functions with fixed search paths and explicit execute grants. Forced RLS protects organizations, application users, memberships, shops, assignments, invitations, invitation assignments, and audit events. `actor_accessible_shops` is an invoker-security view, so it cannot bypass the underlying shop policy.

## Catalog and units

A stock-item family provides provenance across shops. Each shop-owned stock item is independent and has its own name, status, reorder threshold, balance, and history. A destination shop cannot clone the same family twice.

Units are dimension based:

- mass: `mg`, `g`, `kg`, canonical `g`;
- volume: `ml`, `l`, canonical `ml`; and
- count: `each`, canonical `each`.

Conversions use exact decimal arithmetic. Quantities persist as `numeric(24,6)`, monetary values as `numeric(20,6)`, and unit costs as `numeric(24,12)`. Canonical conversions reject any exact value that the persistence scale cannot represent; display conversions preserve their full plain-decimal precision. Rounding occurs only at display boundaries.

## Inventory ledger

Inventory movements are insert-only facts grouped by an inventory transaction. Each movement records command ID, source type and ID, deterministic sequence, shop and item, quantity delta, inventory-value delta, unit-cost snapshot, actor, and timestamp.

Balances are a rebuildable projection containing quantity, inventory value, weighted-average cost, and a concurrency version. Posting commands:

1. claim a caller-generated idempotency key;
2. acquire locks for affected shop/item keys in stable order;
3. validate permissions, units, and non-negative results;
4. insert the transaction and immutable movements;
5. update balance projections and versions;
6. insert the audit event; and
7. commit atomically.

Database grants and defensive triggers prohibit movement updates and deletes. Composite database references require every movement's copied organization, shop, command, source, actor, and effective-time fields to match its parent transaction, and require completed idempotency records to match that transaction's organization, shop, command, and key. Database checks reject negative projections and malformed known or unknown movement valuations. A future POS milestone must define negative-stock valuation before it can post sales; Foundation commands reject negative results.

Gate 3 claims the organization-scoped idempotency record before inventory locks, fingerprints a canonical stable-order payload, and acquires transaction advisory locks for every shop/item key in sorted order. Concurrent first movements create the projection row under that lock. A completed retry returns its stored result; key reuse with a different fingerprint and command-ID reuse with another key are rejected.

A known inflow adds exact value and recomputes weighted base-unit cost. RM0 remains known. An unknown-valued inflow keeps value and average cost null until a future explicit cost-correction workflow resolves it; Gate 3 rejects outbound valuation while cost is unknown. Outbound value is otherwise derived from the current weighted value and cannot cross below zero; reaching zero forces quantity and value to zero with a null average. The invoker-security replay view derives quantity, known/unknown value, average, and version solely from movements.

## Receiving, cloning, and stocktakes

Receipt lines retain pack count, amount per pack, input unit, and price per pack. Database validation recomputes the exact normalized quantity and total value from those snapshots. Drafts remain mutable for assigned receiving roles; posting calls the shared inventory service in the same actor transaction, links the resulting transaction, and makes the receipt and lines immutable.

Cloning copies catalog metadata and family provenance only. The destination may receive an opening movement with a user-confirmed total or base-unit cost. The source average cost is retained only as a suggestion snapshot and is never accepted implicitly. Provenance and an optional opening transaction commit atomically; history, balances, receipts, stocktakes, and future edits never synchronize.

A stocktake draft captures expected quantities and balance versions. A full draft must contain exactly every active item in its authoritative shop; archived items are excluded, and cycle drafts remain explicit subsets. Staff may enter physical counts. Owner or assigned manager finalization acquires the ledger's stable item locks before checking every version and posts all variance movements atomically; any stale line rejects the complete finalization before idempotency or ledger effects. The generic posting API rejects empty movement sets. A narrowly typed stocktake-only entry records an all-zero finalization as an idempotent transaction and audit event with no invented movement.

Stock status is derived for active catalog items by an invoker-security view from the current quantity and shop-item threshold as `negative`, `out`, `low`, or `ok`. Archived items leave the operational status query. The negative branch is retained for the future POS design even though current Foundation posting cannot create it. Foundation does not persist status notifications.

## Production batches

A production batch is an application-owned document with one existing output item and one or more distinct existing input items in the same authoritative shop. Entered quantities and units remain visible beside exact canonical base quantities. Drafts may be created, corrected, listed, retrieved, or deleted by owners and assigned managers or staff.

Posting locks the draft, then enters the inventory service through a material-transfer-only command. The service claims the caller-rendered idempotency contract, locks every input and output item in stable order, derives each outbound value from its locked weighted balance, and assigns the combined material value to the actual output yield. Existing output stock is blended by the normal weighted projection. Insufficient quantity or unknown input cost rolls the entire actor transaction back before any command, ledger, balance, batch-state, or audit effect survives.

The batch links one `production_batch` inventory transaction after posting. Database state checks, composite shop/item references, forced RLS, narrow runtime grants, and mutation guards make the posted header and input lines immutable even to the administrator role. Corrections use the existing compensating stocktake workflow. Recipes, byproducts, split allocation, labour, overhead, expiry lots, and reversals remain outside this module.

## Scratch costing

The calculator is a pure, read-only application service. A direct line converts the used quantity to the stock item's canonical unit and multiplies by current weighted unit cost. A transient-yield line calculates source cost and allocates it by `output used / output yield` within a compatible output dimension. The output dimension may differ from the source, while output quantity and output-used units must remain compatible with each other.

Inputs must be positive and dimension compatible. Zero is a known cost; absence is unknown. If any line has unknown cost, the result is explicitly incomplete, retains a known subtotal, and cannot expose a misleading complete total. The shop query selects active items and balances under `viewInventory`; calculator calls issue no writes and create no catalog, preparation, ledger, balance, idempotency, or audit records.

## Web and UI

The UI uses repository-owned dark-first OKLCH design tokens with persisted light and system alternatives. Minimum touch targets are 44 pixels. Mobile and tablet use bottom navigation, desktop uses compactable side navigation, and tables have equivalent narrow-screen card alternatives. Routes carry explicit shop context. A shop switcher renders only for multi-shop view models. Focus states include form controls, reduced-motion preferences are respected, calculator errors are field-associated, and the reusable dialog traps focus, closes with Escape, and restores its trigger.

Durable interface text lives in the en-MY message catalog. Money and quantity formatting converts exact decimal strings only at the display boundary. Provider-less routes render truthful setup states. `/foundation-preview` is an explicitly labelled, no-persistence UI acceptance harness; it supplies view models directly and grants no session or database authority.

Configured routes use shared provider-backed view models and thin Server Actions. The URL shop ID resolves only across the principal's admitted organizations and is rechecked by the actor transaction and RLS. The shell receives only RLS-visible shops and exposes a switcher for multiple shops. Posting forms render stable caller command and idempotency identifiers so a network retry reuses the command.

Production uses dedicated list, new, and detail routes under `/shops/[shopId]/production` plus one dedicated Server Action with structured field errors. Draft creation and deletion redirect only after the scoped transaction commits; updates and posts revalidate the overview, production, catalog, movement, and detail paths. The five-item mobile navigation remains unchanged, while the overview exposes production as a daily-work action. `/foundation-preview/production` exercises dynamic lines, yield, units, estimates, error and review states without importing a session or persistence action.

Localization defaults to `en-MY`, MYR, and `Asia/Kuala_Lumpur`. Structured action responses use either `{ ok: true, data }` or `{ ok: false, code, messageKey, fieldErrors?, requestId }`. Logs are structured, correlated by request ID, and redact sensitive data.

## Runtime and deployment

Local development uses Docker PostgreSQL and the `pg`-based Drizzle entry module. Cloudflare uses OpenNext and the Neon HTTP/WebSocket-compatible serverless driver. Runtime selection happens at an explicit import boundary; browser and Worker entry graphs never import the local adapter.

No deployment configuration contains credentials. `.env.local` is ignored. Separate migration and runtime URLs make privilege separation visible locally and in hosted configuration.

## Verification strategy

- Unit tests cover decimal parsing, conversions, weighted averages, receipt and production normalization, material-value transfer, clone rules, stocktake variance, and direct/yield costing.
- PostgreSQL integration tests run under the actual runtime role and cover RLS, invitations, idempotency, concurrency, immutability, replay, atomicity, production transfer and rollback, cloning, and stale stocktakes.
- Playwright covers the explicit acceptance harness at 390×844, 820×1180, and 1440×900, including overflow, navigation adaptation, target sizes, visible focus, theme persistence, dialog focus, calculator and production interactions, and locale punctuation.
- Next.js and OpenNext builds guard platform compatibility and prevent accidental `pg` inclusion in the Worker bundle.
- Live provider checks remain credential-dependent and separate from local acceptance.

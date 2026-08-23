# Stock Tooling

## Product intent

Stock Tooling is an invitation-only, multi-shop inventory application for small food and beverage operators in Malaysia. It gives shop teams an exact, auditable view of ingredient stock, receipts, production batches, stocktake adjustments, and current weighted costs without coupling the first release to point-of-sale or recipe workflows.

The product is designed for touch-first daily use, exact inventory accounting, explicit shop context, and deployment to Cloudflare Workers with Neon providing identity and PostgreSQL.

## Foundation scope

The Foundation milestone includes:

- invitation-only identity admission with application-owned memberships and roles;
- organizations, shops, and multi-shop assignments for owners, managers, and staff;
- shop-owned stock catalog records and dimension-based units;
- immutable inventory movements and rebuildable balance projections;
- pack-aware receiving with weighted-average cost;
- independent cross-shop catalog cloning with an optional opening balance;
- draft and finalized stocktakes with stale-count protection;
- derived negative, out, low, and okay stock states;
- a read-only scratch calculator for direct and transient-yield costing;
- responsive, accessible, dark-first application surfaces; and
- local PostgreSQL development plus Cloudflare/OpenNext production packaging.

## Deferred scope

The following are deliberately deferred and must not be inferred from Foundation interfaces:

- recipes, production templates, scheduling, byproducts, labour, and overhead allocation;
- expiry and lot tracking;
- saved products and recipes;
- point-of-sale and offline sales;
- reports and analytics;
- persistent notifications; and
- automatic synchronization of cloned records.

## Roles

| Capability                                 | Owner | Assigned manager | Assigned staff |
| ------------------------------------------ | ----: | ---------------: | -------------: |
| Access all organization shops              |   Yes |               No |             No |
| Manage shops, invitations, and assignments |   Yes |               No |             No |
| Manage assigned-shop catalog               |   Yes |              Yes |             No |
| Receive stock                              |   Yes |              Yes |            Yes |
| Produce stock                              |   Yes |              Yes |            Yes |
| Clone or archive stock items               |   Yes |              Yes |             No |
| Enter stocktake counts                     |   Yes |              Yes |            Yes |
| Finalize stocktakes                        |   Yes |              Yes |             No |
| View inventory and use costing             |   Yes |              Yes |            Yes |

Every application query and mutation must derive authorization from application-owned membership and shop-assignment data. Neon Auth supplies identity and session claims only. A remembered shop is navigation state; `/shops/[shopId]/...` is authoritative operational context.

## Domain invariants

- Inventory history is append-only. Posted facts are corrected with compensating movements, never edits or deletes.
- Quantities and monetary values remain decimal strings across application boundaries and PostgreSQL `numeric` values at rest.
- Canonical quantities use grams, millilitres, or each. Input units must match the stock item's dimension.
- A posting command is atomic, idempotent, audited, and serialized for all affected item balances in stable item order.
- A posted production batch consumes inputs at locked current weighted costs and transfers their combined material value into one actual output yield.
- Production drafts remain editable and deletable; posted batches and lines are immutable and corrections use compensating stocktakes.
- Foundation posting commands cannot create negative balances.
- A balance can be rebuilt solely from immutable movement data.
- A stocktake finalization fails as a whole when any captured balance version is stale.
- A clone is an independent destination item. It shares family provenance but never history or future edits.
- Unknown cost is not zero. Any calculator result containing an unknown input is explicitly incomplete.
- Calculator operations never persist drafts or create inventory records.

## Platform constraints

- Node.js 24 and pnpm 11 are the supported local toolchain.
- Next.js 16 App Router and React 19 provide the web application.
- TypeScript is strict; features live under `src/modules/<feature>/{domain,application,infrastructure,ui}`.
- PostgreSQL is the source of truth. Drizzle owns schema declarations and forward-only migrations.
- Local database access uses the Node PostgreSQL driver from a local-only entry module. Cloudflare production access uses the Neon serverless driver from a separate entry module.
- Runtime database credentials are never migration credentials. Runtime access is constrained by grants and forced row-level security.
- Cloudflare Workers packaging is produced by OpenNext with `nodejs_compat`.
- UI strings, MYR formatting, and time zone behavior default to `en-MY` and `Asia/Kuala_Lumpur`.
- The interface is dark-first, supports light/system themes, and targets WCAG 2.2 AA.

## Delivery gates

1. Documentation, project scaffold, local PostgreSQL, and OpenNext packaging.
2. Identity, shops, role matrix, invitations, and row-level security.
3. Catalog, immutable ledger, balance concurrency, and weighted costing.
4. Receipts, cloning, stocktakes, and stock-status queries.
5. Scratch calculator, responsive business UI, accessibility, and final integration.
6. Production batches with exact material-value transfer, draft review, immutable posting, and responsive acceptance coverage.

Each gate is inspected and verified before dependent work begins. Live Neon Auth, Neon database, and Cloudflare smoke tests require user-provided credentials and remain separate production-readiness checks.

## Delivery workflow

- Deliver one product module at a time and stop for review before starting the next module.
- Keep each module reviewable as one vertical slice: domain rules, persistence, application services, tests, and only the UI needed to exercise it.
- Defer polished UI work until the module's behavior and terminology have been approved through the simple testing surface.
- Keep shared schema or platform changes scoped to the module that requires them.

## Design Workflow

- Open Design: skipped
- Mode: none
- Direction: Operational ledger prototype for overview, stock detail, receiving, and production
- Artifact: `/foundation-preview`
- Revisit: explicit redesign

## Implemented foundation status

- Gate 1 establishes the project/runtime scaffold and local delivery tooling.
- Gate 2 implements application-owned organizations, users, memberships, shops, assignments, invitations, audit events, actor-scoped transactions, the centralized role matrix, and forced PostgreSQL RLS.
- Gate 3 implements canonical units, shop-owned catalog items, immutable inventory facts, idempotent serialized posting, exact weighted balances, and full movement replay.
- Gate 4 implements exact receipt documents, independent clone provenance with confirmed openings, versioned stocktakes, and invoker-safe derived stock status.
- Gate 5 implements the exact read-only scratch calculator, en-MY formatting boundary, translated responsive route surfaces, dark/light/system themes, accessible interaction primitives, and exact-viewport UI acceptance coverage.
- Gate 6 implements production-batch drafts, assigned-role production permission, exact locked-cost material transfer, immutable idempotent posting, dedicated production routes and Server Action, and a no-persistence acceptance fixture.
- The official Neon Auth Next server adapter owns auth handling, sign-in/out, and verified-email session lookup when provider configuration is present. Application membership remains the admission authority.
- Approved routes load RLS-filtered data and invoke existing services through thin authenticated Server Actions; without credentials they stay visibly provider-gated. The preview remains a no-persistence fixture.
- Local setup never overwrites an existing `.env.local`; the repeatable demo seed runs through the runtime role and scoped services.

## Completion definition

Foundation is locally complete when a clean checkout can install dependencies, start PostgreSQL, apply migrations, seed through domain commands, pass formatting/lint/type/unit/integration/e2e checks, build with Next.js, and package and preview through OpenNext. Completion does not include a deployment or certification against live providers.

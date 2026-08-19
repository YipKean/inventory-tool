# Stock Tooling

Cloudflare-ready, multi-shop inventory tooling for small food and beverage teams. Foundation Gates 1–5 provide the runtime scaffold, application authorization, shop catalog, immutable ledger, exact weighted balances, receiving, cloning, stocktakes, derived stock status, scratch costing, and responsive accessible application surfaces. Deferred work stays scoped in [PROJECT.md](PROJECT.md).

## Requirements

- Node.js 24
- pnpm 11
- Docker Desktop with Compose

## Local setup

1. Run `powershell -File scripts/setup.ps1` to create `.env.local` with generated local-only credentials. If it exists, the script exits without changing it.
2. Run `pnpm install`.
3. Run `pnpm db:up`.
4. Run `pnpm db:migrate` after the database is healthy.
5. Run `pnpm dev` and open `http://localhost:3000`. A phone on the same local network can use the computer's `192.168.1.x:3000` address; that development subnet is allowed to load Next.js client assets.

The compose initialization creates separate migration and runtime roles. Gate 2 migrations add the application schema, column-scoped runtime mutation grants, and forced RLS before application data access is enabled. Production adapters expose scoped transaction callbacks instead of raw pools or database handles. Never reuse local credentials outside local development.

## Commands

| Command                                                                        | Purpose                                                  |
| ------------------------------------------------------------------------------ | -------------------------------------------------------- |
| `pnpm dev`                                                                     | Run the Next.js development server                       |
| `pnpm build`                                                                   | Produce the Next.js production build                     |
| `pnpm preview`                                                                 | Build and preview the OpenNext Worker locally            |
| `pnpm cf:build`                                                                | Package the Worker without deploying                     |
| `pnpm cf:check`                                                                | Package the Worker and reject local `pg` imports         |
| `pnpm format`                                                                  | Format source and documentation                          |
| `pnpm format:check`                                                            | Verify formatting                                        |
| `pnpm lint`                                                                    | Run ESLint                                               |
| `pnpm typecheck`                                                               | Run strict TypeScript checks                             |
| `pnpm test`                                                                    | Run Vitest once                                          |
| `pnpm test:integration`                                                        | Run PostgreSQL contracts using the actual runtime role   |
| `pnpm e2e`                                                                     | Run Playwright tests against a production Next.js server |
| `pnpm db:up`                                                                   | Start local PostgreSQL                                   |
| `pnpm db:down`                                                                 | Stop local PostgreSQL without deleting data              |
| `pnpm db:generate`                                                             | Generate a forward-only Drizzle migration                |
| `pnpm db:migrate`                                                              | Apply pending migrations with migration credentials      |
| `pnpm db:check`                                                                | Validate Drizzle migration/schema consistency            |
| `pnpm db:studio`                                                               | Open Drizzle Studio with migration credentials           |
| `pnpm bootstrap:owner -- --organization "Example" --email "owner@example.com"` | Create the first organization owner invitation           |
| `pnpm seed -- --organization <uuid> --subject <subject> --email <email>`       | Idempotently seed demo stock through scoped services     |

## Configuration

`.env.local` is ignored by Git. `MIGRATION_DATABASE_URL` and `RUNTIME_DATABASE_URL` are intentionally distinct. Hosted Neon Auth and Cloudflare values are placeholders until credentials are explicitly supplied.

Neon Auth uses `NEON_AUTH_BASE_URL` and a `NEON_AUTH_COOKIE_SECRET` of at least 32 characters. Without both, routes show provider setup. When configured, the official Next server SDK owns auth handling, sign-in/out, and session lookup. Only a verified email becomes a principal; application admission still comes from the database.

The first-owner bootstrap command must run after migrations with migration credentials. It prints the raw invitation token exactly once; the database stores only its hash. If a live invitation already exists, the command refuses to replace or recover it.

The seed command requires an existing organization and admitted owner subject/email. It uses the runtime role and scoped application services. A fixed business idempotency key makes a second run return the original posting without changing balances or history.

Configured routes load real RLS-filtered view models and submit thin Server Actions to existing services. Unconfigured routes never emulate Neon Auth. An authenticated subject receives no application access until a matching invitation is accepted and an application membership exists.

Gate 3 adds bounded `/shops/[shopId]/catalog`, item-detail, and movement surfaces. They intentionally do not fabricate a session: real catalog rows and movements are available only through the scoped runtime callbacks after provider-backed admission. Run `pnpm test:integration` with local PostgreSQL to verify the real runtime-role catalog, ledger, concurrency, and replay contracts.

Gate 4 adds bounded receiving, receipt-detail, clone, stocktake, and shop-status surfaces under the authoritative shop URL. Mutation services are complete behind the scoped runtime boundary; these pages still refuse to fabricate a Neon session or unbacked business data. The PostgreSQL suite verifies document immutability, exact snapshots, clone independence, stale-count rejection, idempotency, and RLS-derived status.

Gate 5 adds `/shops/[shopId]/calculator`, exact direct/yield costing, translated en-MY route surfaces, responsive navigation, persisted dark/light/system themes, and accessible interaction primitives. `/foundation-preview` is a labelled no-persistence view-model harness for local UI acceptance; it never supplies a session or writes application data. Install the pinned browser once with `pnpm exec playwright install chromium`, then run `pnpm e2e` for the exact mobile, tablet, and desktop viewport suite.

OpenNext emits its Worker to `.open-next/`. `pnpm cf:build` is a packaging check only and performs no deployment.

## Project references

- [Product contract](PROJECT.md)
- [Architecture](ARCHITECTURE.md)
- [Decision records](docs/decisions)
- [Project diary](DIARY.md)

# Decisions

## Money type

Chosen: `NUMERIC(18, 2)` in PostgreSQL (`Decimal` in Prisma), serialized as 2-decimal `String` in GraphQL (`prisma/schema.prisma`, `src/wallet/wallet.service.ts`).

Kept away from `DOUBLE PRECISION` because binary floats drift on decimal sums. I checked the seed data with `DOUBLE PRECISION` directly in Postgres: Bob's account 201 comes out as `620.5700000000002` instead of `620.57`, account 202 as `309.40000000000003`, and 203 as `150` without trailing decimals. Returning strings in GraphQL avoids losing precision in JSON too. Minor units (`BIGINT` cents) would also work, but the existing data is already in major units and `NUMERIC(18, 2)` lets Postgres do exact arithmetic cleanly.

## Primary keys and seed data

Chosen: `SERIAL` ids with sequences synced in a follow-up migration (`prisma/migrations/20261222112142_fix_schema_types_sequences_indexes/migration.sql`).

The seed migration inserts explicit ids (`1..10`, `101..1001`, `1..70`), which leaves PostgreSQL `SERIAL` sequences at `1`. Because of that, the very first insert after the seed fails with a unique constraint error on `id = 1`. I kept the original migrations untouched and added a new migration that calls `setval(...)` on all three sequences using `MAX(id)`.

## Balance and available

Chosen: `balance` is net `COMPLETED` transactions; `available` subtracts active outgoing `HELD` transactions with no child rows (`src/wallet/wallet.service.ts`).

`FAILED` rows are ignored. For `balance`, every `COMPLETED` row moves settled money (`incoming - outgoing`). For `available`, we also subtract outgoing `HELD` rows where `NOT EXISTS (SELECT 1 FROM transactions c WHERE c.parent_id = t.id)`. Incoming `HELD` rows are excluded from both because uncleared deposits cannot be spent.

Example from Alice's account `101` (`balance = 5723.68`, `available = 5423.68`):

- `#4` (45.67 HELD) -> `#5` (45.67 COMPLETED): hold is closed, only `#5` affects balance.
- `#23` (80.00 HELD) -> `#24` (64.50 COMPLETED): partial capture closes the hold completely, only 64.50 is deducted.
- `#25` (25.00 HELD) -> `#26` (25.00 FAILED): voided hold, no impact.
- `#22` (300.00 HELD, no child): still active, reduces `available` by 300.00.
- `#27` (1000.00 incoming HELD) and `#32` (200.00 incoming HELD from `102`): ignored on `101` until completed (meanwhile `#32` reduces `102`'s `available` from `501.23` to `301.23`).

## Monthly stats

Chosen: UTC calendar months, net-expense handling for refunds/chargebacks, own-account transfers excluded, grouped by `(month, currency)` (`src/wallet/wallet.service.ts`).

Months are cut explicitly with `AT TIME ZONE 'UTC'` so DB/container timezone cannot shift boundary rows (`#11`, `#21`, `#45`, `#58`). Transfers between two accounts of the same user (`#6`, `#31`, `#54`, `#55`) are excluded since moving money between own accounts is neither income nor expense.

For refunds and chargebacks, a recursive CTE walks `parent_id` up through `COMPLETED` parents (stopping before `HELD`, so captures like `#5`, `#24`, `#61` stay regular expenses). Refunds (`#9`, `#13`, `#21`, `#36`, `#62`) and chargebacks (`#52`) reduce `expense` instead of inflating `income`, and a chargeback reversal (`#53`) adds it back to `expense` (so Bob's April `2026-04` nets to `0.00` instead of fake +400/-400). Cross-month refunds can make a month's net expense negative (e.g. Charlie's `2026-03` is `-120.00`), which I prefer over rewriting past months.

Stats are grouped by `(month, currency)` and `MonthlyStat` exposes `currency` plus an optional `currency` filter argument. Summing USD and EUR into one number makes no sense without FX rates.

## Mutations and concurrency

Chosen: PostgreSQL row locks (`SELECT ... FOR UPDATE` on `accounts`) inside `prisma.$transaction`, ordered by `id ASC` for transfers, plus optional `idempotency_key` (`src/wallet/wallet.service.ts`).

In-memory locks do not work across two replicas. Locking the `accounts` row serializes all concurrent balance checks and inserts for that account in Postgres while leaving other accounts unblocked. In `transfer`, both accounts are locked with `ORDER BY id ASC FOR UPDATE` so opposite transfers (`A -> B` and `B -> A`) always acquire locks in the same order and cannot deadlock. `withdraw` and `transfer` check `available` (not `balance`) after taking the lock, and `transfer` checks currency equality.

I tested this against the 2-replica setup with 10 parallel withdrawals of 100.00 against an account with `available = 302.23`: 3 succeeded, 7 failed with `Insufficient available funds`, leaving `2.23`. Running 10 parallel opposite transfers (`101 <-> 102`) also completed with zero deadlocks.

## Nested data in GraphQL

Chosen: `@ResolveField` + per-request `DataLoader` in GraphQL context + SQL aggregations (`src/wallet/wallet.loaders.ts`, `src/wallet/resolvers/`).

Each request creates fresh DataLoaders in `GraphQLModule` `context`, so batching/caching is scoped to a single request and resolvers stay singletons. `balance` and `available` share one `accountSummary` loader, and `transactions` only runs if the client selects that field.

For the README query without `transactions`, 4 SQL queries hit PostgreSQL:

1. `SELECT` user by `name` (unique index)
2. `SELECT` accounts by `user_id`
3. One batched `SELECT ... GROUP BY a.id` for `balance` and `available` across all user accounts
4. One `WITH RECURSIVE` aggregation query for `monthlyStats`

## Database initialization

Chosen: separate one-shot `migrate` service in `docker-compose.yml` running `prisma migrate deploy` before `app` starts (`docker-compose.yml`, `Dockerfile`, `Makefile`).

Running `prisma migrate deploy` inside each replica's entrypoint creates unnecessary startup contention across replicas and forces shipping the Prisma CLI in the runtime image. With a dedicated `migrate` container (`depends_on: db (service_healthy)`) and `app` waiting for `migrate (service_completed_successfully)`, migrations run once before either replica boots. I also removed `--abort-on-container-exit` from `Makefile` because it tore down the stack as soon as `migrate` exited with code 0. In Kubernetes I would use the same pattern via a Helm pre-upgrade Job hook or initContainer.

## Dockerfile

Chosen: multi-stage build (`builder`, `migrator`, `runner`) on `node:24-alpine` (`Dockerfile`, `.dockerignore`).

`builder` installs all dependencies, runs `prisma generate` (with `tsconfig.json` already copied so Prisma 7 emits `.js` ESM imports), and compiles NestJS into `dist/`. `migrator` is only used by the `migrate` service. The final `runner` stage installs prod-only deps with `npm ci --omit=dev --ignore-scripts`, copies `dist/` (~635 kB), runs as non-root `USER node`, and starts directly with `node dist/main.js` so `SIGTERM` triggers NestJS shutdown hooks cleanly.

The resulting `runner` image is ~770 MB unpacked (base alpine + Node 24 ~173 MB, prod `node_modules` including Prisma runtime and Apollo ~429 MB) and starts in ~1-2 seconds.

## Template conventions

Chosen: removed `.claude/skills`, `AGENTS.md`, `CLAUDE.md`, and `.DS_Store`; kept only the genuinely useful practices.

Removed / rejected:

- `wallet`: rejected `Float` amounts, in-memory `AccountLockService` (`nginx.conf` has no sticky sessions anyway, and in-memory locks break across replicas), and in-memory `BalanceCacheService` (stale balances across 2 replicas).
- `architecture`: rejected splitting a small wallet service into 3 TCP microservices + CQRS boilerplate.
- `nestjs-graphql`: rejected `numberScalarMode: 'integer'` and eager loading all transactions into JS memory on every `user` query.
- `docker`: rejected single-stage image, installing `make` in runtime, running migrations inside every replica, and the `17s` healthcheck interval.
- `nestjs`: kept port `3000` (matches `nginx.conf`), rejected `3917`.
- `prisma`: kept `src/generated` out of git (in `.gitignore`) and generate it during Docker build instead of committing generated files.
- `git-commit` / `testing`: did not adopt the artificial `Changelog:` trailer or forced `tests/` mirror convention.

Kept:

- `app.enableShutdownHooks()` in `src/main.ts`
- Not editing previously applied migrations (added a new migration instead)
- Strict TypeScript settings (`noImplicitAny`, `strictNullChecks`, `noFallthroughCasesInSwitch`)

## What I delegated

Chosen: wrote the implementation and SQL manually; relied on standard tooling (`prisma migrate`, `eslint`, `prettier`, `tsc`, Docker BuildKit) for scaffolding, formatting, and checks.

Prisma CLI generated the base migration DDL and typed client, after which I manually added `USING ROUND(...)`, `CHECK` constraints, and sequence `setval` calls. Verified everything manually with `npm run lint`, `npm run build`, direct `psql` checks against the seed data, and live `curl` tests against the 2-replica Docker Compose stack (including parallel withdraw/transfer stress tests).

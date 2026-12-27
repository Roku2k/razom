# 00 — Database connection and migrations

**Status:** implemented (v1.1, renumbered from 01)
**Depends on:** _core.md
**Decision note:** /decisions/002-database.md
**Jira:** RAZ-12

## 1. Goal
Let the app on dev use the database, and keep every database change as a reviewed file in
the repo, so that later features can store data safely.

## 2. User stories
- US-00-1: As the product owner, I want one page that tells me if the database works, so
  that I can check an environment without technical tools.
- US-00-2: As the developer agent, I want database changes to be applied automatically
  after a merge, so that nobody edits tables by hand.

## 3. Technical choices
- **Driver:** `pg` (node-postgres) with Drizzle ORM. It must support interactive
  transactions, which joining will need.
- **Files:** database code in `src/db/`, migrations in `src/db/migrations/`.
- **Settings:** the app reads `DATABASE_URL`; migrations read `DATABASE_URL_UNPOOLED`. Both
  are set in Vercel, never in the repo.
- **Connecting:** only when a request first needs the database, never while building.
- **First migration:** an empty custom one (`npx drizzle-kit generate --custom --name init`).
  It proves the mechanism; it creates no tables for the app.
- **Function region:** `fra1` (Frankfurt), set in `vercel.json`, next to the database.

## 4. When migrations run
The Vercel build runs `next build` first and the migration step second. The step applies
migrations only when **all** of these are true:

| Vercel variable | Value |
|---|---|
| `VERCEL_ENV` | `preview` |
| `VERCEL_GIT_COMMIT_REF` | `dev` |
| `VERCEL_GIT_REPO_OWNER` | `Roku2k` |

In every other case (PR previews, `release`, `main`, a local build, CI) the step prints
"Migrations skipped" and succeeds. The decision is a pure function that takes the variables
as input, so it can be tested without Vercel.

## 5. Status page
`GET /api/health` runs `select 1` and returns JSON. It is never cached.

| Situation | HTTP status | Body |
|---|---|---|
| Query succeeds within 5 seconds | 200 | `{"database":"ok"}` |
| Query fails or takes longer than 5 seconds | 503 | `{"database":"error"}` |
| `DATABASE_URL` is missing or empty | 200 | `{"database":"not_configured"}` |

## 6. Acceptance criteria
"Test" = automated test with a fake database. "Manual" = checked by Valerii on dev.

**Status page**
- AC-00-1 (test): Given the query succeeds, when `/api/health` is requested, then it returns
  200 and `{"database":"ok"}`.
- AC-00-2 (test): Given the query fails with an error whose message contains a connection
  string, when `/api/health` is requested, then it returns 503 and exactly
  `{"database":"error"}`, and neither the response nor the log contains that string.
- AC-00-3 (test): Given the query has not answered after 5 seconds, when `/api/health` is
  requested, then it returns 503 and `{"database":"error"}`.
- AC-00-4 (test): Given `DATABASE_URL` is missing or empty, when `/api/health` is requested,
  then it returns 200 and `{"database":"not_configured"}` and no connection is attempted.
- AC-00-5 (test): Given any of these answers, then the response has
  `Cache-Control: no-store`.

**Migrations**
- AC-00-6 (test): Given the three variables have the values in section 4, then the decision
  function returns "run".
- AC-00-7 (test): Given any one of the three variables is missing or different, then the
  decision function returns "skip". Cases include a PR branch, `release`, `main` with
  `VERCEL_ENV` = `production`, and no variables at all.
- AC-00-8 (test): Given migrations should run and `DATABASE_URL_UNPOOLED` is missing, then
  the step fails with the message "DATABASE_URL_UNPOOLED is not set".
- AC-00-9 (test): Given a migration fails, then the step ends with a non-zero exit code and
  logs the migration error without any connection string.
- AC-00-10 (test): Given the `build` script in `package.json`, then the migration step comes
  after `next build` and runs only if the build succeeded.

**Whole system**
- AC-00-11 (manual): Given the PR is merged into `dev` and deployed, when Valerii opens
  `https://razom-dev.vercel.app/api/health`, then he sees `{"database":"ok"}`, and the
  Vercel build log shows that the first migration was applied.
- AC-00-12 (test): Given no database variables are set, when `src/db` is imported, then
  nothing throws. (CI has no database, so the existing checks also cover this.)

## 7. Edge cases
- EC-00-1: The database is asleep → the first request waits for it to wake, within the
  5-second limit.
- EC-00-2: A migration fails → the deployment fails and Vercel keeps the previous version
  online. Each migration runs in a transaction, so a failed one leaves nothing behind.
- EC-00-3: `next build` fails → the migration step does not run, so the database is unchanged.
- EC-00-4: No new migrations → the step succeeds and changes nothing.
- EC-00-5: The new tables exist a few seconds before the new version is online → a migration
  must not break the version that is still running. Removing or renaming a column takes two
  releases. Reviewers check this for every later migration.
- EC-00-6: Two deployments of `dev` at the same time → not handled. Accepted for now.

## 8. States and data
None. This spec adds no tables and no product states.

## 9. Out of scope
- Tables for users, breakfasts or anything else.
- Databases and migrations for `release` and prod. Until then `release` uses the dev
  database but never migrates it.
- Test users (00-test-sign-in.md) and other test data (separate ticket).
- Backups.

## 10. Success metrics
- Primary: AC-00-11 passes on the first deployment after the merge.
- Guardrail: `razom-seven.vercel.app` (prod, no database) keeps opening as before.

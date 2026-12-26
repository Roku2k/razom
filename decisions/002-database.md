# 002 — Database: Neon Postgres with Drizzle

**Date:** 2026-12
**Status:** decided
**Spec:** /specs/00-database-connection.md

## Problem
Sign-in, joining and check-in all need to store data. The repo has no database yet.

## Constraints
- Three environments (dev, release, prod) need separate databases.
- No budget before launch.
- Activity comes in weekends, so a quiet week must not switch the database off.

## Options considered
- **Neon (free plan):** Postgres, many projects, sleeps when idle and wakes on the next query.
- **Supabase (free plan):** Postgres with a friendlier dashboard and ready-made sign-in, but
  2 active projects at most, and a project is paused after a week without activity.

## Decision
Neon, region Frankfurt, one Neon project per environment. Tables and migrations are managed
with Drizzle; migrations are plain SQL files in the repo.

## Why
- Three separate databases fit the free plan, and nobody has to wake them by hand.
- Razom has its own sign-in rules, so a ready-made sign-in service adds little.
- SQL migrations can be read by a person and by the review agent.

## Consequences
- The free plan has no proper backups → upgrade prod before real users join.
- Both options are Postgres, so moving later stays possible. The app uses a standard
  Postgres driver, not a Neon-only one.

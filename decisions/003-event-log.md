# 003 — Events are stored in our own database

**Date:** 2026-12
**Status:** decided
**Spec:** /specs/13-event-log.md

## Problem
The BRD has six measurable objectives (O1–O6). Every funnel step must be recorded to measure them.

## Options considered
- **An analytics tool** (PostHog, Google Analytics, Amplitude): ready-made charts, but another
  company receives data about users, and it usually needs a consent banner.
- **A table in our own database:** no extra cost or account, but no ready-made charts.

## Decision
One `events` table in the Razom database.

## Why
- All events we need happen on the server, where our own table is the simplest place.
- About 100 users are expected in the first 8 weeks, so simple queries are enough.

## Consequences
- Dashboards are not included. Numbers come from queries until that is not enough.
- Taps and page views are not tracked. If they are needed later, this decision is reopened.

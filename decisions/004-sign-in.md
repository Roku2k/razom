# 004 — Sign-in: own codes and sessions, Telegram Gateway and Resend

**Date:** 2026-12
**Status:** decided
**Spec:** /specs/01-sign-in.md

## Problem
Users sign in with a 4-digit code sent by Telegram or email (F-01). We need a way to send the
codes and to keep people signed in.

## Decision
- Razom creates, stores and checks the codes itself, for both flows.
- **Telegram Gateway** delivers codes to Telegram, **Resend** to email. Both are called over
  plain HTTPS, without their libraries.
- The access token is a long random text. The database keeps only its SHA-256 hash.
- Automated tests use PGlite, a small Postgres that runs inside the tests.

## Why
- One set of rules (2 minutes, 5 attempts) for both flows, and one place to test it.
- Signing out must end the session on the server. With a random token that means deleting one row;
  a signed token (JWT) would stay valid.
- A 4-digit code has only 10,000 combinations, so limits on attempts and requests matter more
  than the code itself. The FRS has the 5 attempts and the 60 seconds; spec 01 adds limits per
  hour, per day and per network.
- The limits live in SQL, so a fake database could not prove that they work.

## Consequences
- Until Razom has its own domain, Resend delivers only to Valerii's own address.
- Until credit is added, Telegram delivers only to Valerii's own number.
- The server needs one more secret, `AUTH_SECRET`.

# 001 — Check-in with a group code

**Date:** 2026-11
**Status:** decided
**Spec:** /specs/03-check-in-code.md

## Problem
No-show rules (warning → pause → removal) and the "held breakfast" metric both
depend on knowing who actually came. Without a reliable check-in, the no-show
rules would punish people on guesswork, and the pricing trigger (80% of joins
becoming held breakfasts) can't be measured.

## Constraints
- No venue partnerships at launch, so venue staff can't confirm anyone.
- No marketing budget and a solo team, so the solution must run without manual work.
- Users meet strangers, so the check-in must not expose names or extra personal data.

## Options considered
- **Self-report:** each user taps "I'm here" on their own.
- **Location check (GPS):** the app checks the user is near the venue.
- **Group code:** one participant holds a code; the others enter it to confirm arrival.

## Decision
Group code: one participant per breakfast (the one with the most breakfasts attended)
sees a 4-digit code during the breakfast window; others enter it to confirm arrival.
If the holder hasn't arrived by 15 minutes after start, the code passes to the next
person who says they're here.

## Why
- The goal is to know who actually came, confirmed **within the group**: a code can
  only be entered by someone sitting with the person who holds it.
- Self-report can't be confirmed by anyone else, so no-show rules would rest on trust.
- The group code is already specified for MVP (spec 03) and needs no extra setup.
  GPS can be considered in later versions.

## Consequences
- Attendance becomes evidence-based, so no-show rules and appeals have a basis.
- Depends on the holder showing up → handover rule needed.
- 4-digit codes can be guessed → 5 wrong attempts lock code entry for that user for 3 minutes (spec 03).
- The holder, and whoever takes over at handover, confirm their own arrival without proof. Accepted for MVP (spec 03, section 7).

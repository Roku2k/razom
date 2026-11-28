# 001 — Check-in with a group code

**Date:** 2026-11
**Status:** draft (options and reasoning to be completed by Valerii)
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
<!-- Confirm or edit: these are the options to compare. -->
- Self-report ("I'm here" button only)
- Location check (GPS near the venue)
- Code shown by venue staff
- Group code held by one participant

## Decision
Group code: one participant per breakfast (best attendance record) sees a 4-digit
code during the breakfast window; others enter it to confirm arrival. If the holder
hasn't arrived 15 minutes after start, the code passes to the next person who says
they're here.

## Why
<!-- Add your reasoning: why the group code beat the other options. -->

## Consequences
- Attendance becomes evidence-based, so no-show rules and appeals have a basis.
- Depends on the holder showing up → handover rule needed.
- 4-digit codes can be guessed → 5 wrong attempts lock check-in for that user (AC-03-12).

# 03 — Check-in with group code (domain logic)

**Status:** draft
**Depends on:** _core.md
**Decision note:** /decisions/001-check-in-group-code.md
**Scope of this spec:** the check-in rules as a pure TypeScript module with unit tests.
No database, no API, no UI — those come in a later spec that uses this module.

## 1. Goal
Confirm who actually came to a breakfast, without GPS or venue staff, so that
no-show rules and the "held breakfast" metric rely on real attendance.

## 2. User stories
- US-03-1: As a confirmed user, I want to prove I arrived by entering a code from
  someone at the table, so that I'm not marked as a no-show.
- US-03-2: As the code holder, I want to see the code only during the breakfast,
  so that nobody can check in without being there.
- US-03-3: As a group, we want the code to move to someone else if the holder
  doesn't come, so that the rest of us can still check in.

## 3. Acceptance criteria

**Breakfast window**
- AC-03-1: Given a breakfast starting at 11:00, when the time is between 10:50 and
  11:30 inclusive, then the window is open; outside that range it is closed.

**Code**
- AC-03-2: Given a breakfast, when its code is generated, then it is exactly 4 digits
  (0000–9999, leading zeros allowed).
- AC-03-3: Given the window is closed, when anyone requests the code, then no code is
  returned.
- AC-03-4: Given the window is open, when the code holder requests the code, then the
  current code is returned; when any other user requests it, no code is returned.

**Choosing the code holder**
- AC-03-5: Given the confirmed users of a breakfast, when the holder is chosen, then it
  is the user with the most breakfasts attended (attendedCount).
- AC-03-6: Given users who attended at least once and users who never attended, when
  the holder is chosen, then anyone who attended before ranks above everyone who
  never attended.
- AC-03-7: Given two or more users tie for the top rank, when the holder is chosen,
  then one of them is picked at random (the random source is injectable for tests).
- AC-03-8: Only confirmed users can be chosen as holder.

**Checking in**
- AC-03-9: Given the window is open, when the code holder taps "I'm here", then the
  holder becomes arrived (no code needed).
- AC-03-10: Given the window is open and the user is confirmed, when they enter the
  correct current code, then they become arrived.
- AC-03-11: Given a wrong code, when a user enters it, then check-in fails and the
  failed attempt is counted for that user.
- AC-03-12: Given a user has 5 failed attempts for this breakfast, when they try
  again, then check-in is refused for the rest of this breakfast.
- AC-03-13: Given the window is closed, when anyone tries to check in, then it is
  refused.
- AC-03-14: Given a user who is not confirmed for this breakfast, when they try to
  check in, then it is refused.
- AC-03-15: Given a user is already arrived, when they check in again, then nothing
  changes and the result says "already arrived".

**Handover**
- AC-03-16: Given the holder has not checked in by 11:15 (start + 15 min), when
  another confirmed user taps "I'm here" after 11:15, then that user becomes the new
  holder and arrived, a new code is generated, and the old code stops working.
- AC-03-17: Given the holder has already checked in, then handover never happens.
- AC-03-18: Given a handover already happened, then the first tap after 11:15 wins;
  later "I'm here" taps by non-holders require the new code.

**Result at window close**
- AC-03-19: Given the window has closed, when the result is calculated, then every
  confirmed user is either "arrived" or "not arrived", and the breakfast is "held"
  if 3 or more arrived, otherwise "not held".

## 4. Edge cases
- EC-03-1: Only one confirmed user → they are the holder; breakfast can't be held.
- EC-03-2: Everyone is a first-timer → holder is random among all confirmed users.
- EC-03-3: Holder never comes and nobody taps "I'm here" after 11:15 → no handover
  happens; at window close everyone without a check-in is "not arrived".
- EC-03-4: Code entered with spaces or as a number without leading zeros
  (e.g. "42" for "0042") → treated as wrong; input must be exactly 4 digits.
- EC-03-5: Request exactly at 10:50:00 and 11:30:00 → window open (inclusive).
- EC-03-6: A user who left after confirming tries to check in → refused (not confirmed).
- EC-03-7: Clock times are evaluated in Europe/Kyiv, including on DST change weekends.

## 5. States (per confirmed user, during one breakfast)

| State | Entered when | Leaves when |
|-------|--------------|-------------|
| confirmed | Confirmed before 12 h deadline | Checks in → arrived; window closes → not arrived |
| arrived | Correct code, or holder/handover "I'm here" | Final |
| locked | 5 failed attempts | Window closes → not arrived |
| not arrived | Window closed without check-in | Final (no-show handling is spec 04) |

## 6. Data
| Field | Type | Rules |
|-------|------|-------|
| code | string | exactly 4 digits, regenerated on handover |
| holderUserId | string | one per breakfast at a time |
| failedAttempts | number per user | max 5 |
| now | Date | passed in as a parameter — the module never reads the clock itself |

## 7. Out of scope
- No-show consequences (warnings, pauses) — spec 04.
- Storing anything in a database, API endpoints, screens, notifications.
- Showing the code on screen — a later UI spec.

## 8. Success metrics
- Primary: share of confirmed users who successfully check in at held breakfasts
  (target to set after first 4 weeks of real data).
- Guardrail: share of admin appeals where a user says they came but couldn't check in
  — should stay below 5% of check-ins.

## 9. Open questions (for Valerii)
- Q1 (decided): "Best attendance record" = most breakfasts attended (attendedCount),
  not attendance rate.
- Q2 (decided): Handover starts at start + 15 min (11:15).
- Q3 (decided): Keep the 5-attempt lock (AC-03-12) to prevent guessing the code.

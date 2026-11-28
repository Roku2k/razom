# 03 — Check-in with group code (domain logic)

**Status:** ready for review (v3 — after spec review #2)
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

## 3. Module interface
- The module is a set of **pure functions**. Each takes the current check-in state,
  the input, and `now`, and returns a **new state plus a result**. It never mutates
  its input, never reads the clock, and never stores anything.
- **Random source contract:** an injected function `random(): number` that returns a
  number in [0, 1), like `Math.random`. Tests pass a fixed sequence.
  - Tie-break: sort the tied users by `userId` ascending, pick index
    `floor(random() × count)`.
  - Code: `floor(random() × 10000)`, padded with leading zeros to 4 digits.
- **Times are relative to `startsAt`** (the breakfast's start, Europe/Kyiv). Examples
  below use an 11:00 start:
  - window opens at `startsAt − 10 min` (10:50:00), closes at `startsAt + 30 min`
    (11:30:00), both inclusive;
  - handover is possible from `startsAt + 15 min` (11:15:00), inclusive.
- Every action returns either `{ ok: true, state, ... }` or
  `{ ok: false, state, reason }`. On failure, `state` is unchanged except for the
  failed-attempt count where AC-03-12 says so.
- Failure reasons (exact codes):

| reason | When |
|--------|------|
| `WINDOW_CLOSED` | Action outside the breakfast window |
| `NOT_CONFIRMED` | User is not a confirmed member of this breakfast |
| `INVALID_FORMAT` | Input is not exactly 4 digits |
| `WRONG_CODE` | 4 digits, but not the current code |
| `LOCKED` | User has 5 failed attempts since the current code was issued |
| `ALREADY_ARRIVED` | User has already checked in |
| `NOT_HOLDER` | Non-holder requests the code |
| `CODE_REQUIRED` | Non-holder taps "I'm here" when no handover is possible |

- **Validation order.** When several reasons apply, the first one in this order wins:
  - Check-in with a code: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `ALREADY_ARRIVED` →
    `LOCKED` → `INVALID_FORMAT` → `WRONG_CODE`.
  - "I'm here" tap: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `ALREADY_ARRIVED` →
    `CODE_REQUIRED` (if the user is not the holder and no handover is possible).
  - Request the code: `WINDOW_CLOSED` → `NOT_HOLDER`.

## 4. Acceptance criteria

**Breakfast window**
- AC-03-1: Given a breakfast starting at 11:00, when the time is between 10:50:00 and
  11:30:00 inclusive, then the window is open; outside that range it is closed.

**Code**
- AC-03-2: Given a breakfast, when its code is generated, then it is exactly 4 digits
  (0000–9999, leading zeros allowed).
- AC-03-3: Given the window is closed, when anyone requests the code, then it fails
  with `WINDOW_CLOSED`.
- AC-03-4: Given the window is open, when the code holder requests the code, then the
  current code is returned; when any other user requests it, it fails with `NOT_HOLDER`.
- AC-03-5: The current code is valid for the whole window (10:50–11:30), until a
  handover replaces it.
- AC-03-5a: **Code lifecycle.** The code is generated once, when the holder is first
  chosen at the 12 h check. It is regenerated only on a handover. Re-choosing the
  holder before the window (AC-03-9) keeps the same code, because nobody has seen it.

**Choosing the code holder**
- AC-03-6: Given the 12 h check has passed and the breakfast was not cancelled, when
  the holder is chosen, then it is chosen from the confirmed users only.
- AC-03-7: The holder is the confirmed user with the most breakfasts attended
  (attendedCount). Anyone who attended at least once ranks above everyone who never
  attended.
- AC-03-8: Given two or more users tie for the top rank, then one of them is picked at
  random (injected random source).
- AC-03-9: Given the holder leaves the breakfast before 10:50, when the holder is
  re-chosen, then the next user by the same ranking becomes holder, from the users
  still confirmed.

**Checking in**
- AC-03-10: Given the window is open, when the code holder taps "I'm here", then the
  holder becomes arrived (no code needed).
- AC-03-11: Given the window is open and the user is confirmed, when they enter the
  correct current code, then they become arrived.
- AC-03-12: Given a 4-digit code that is not the current code, when a user enters it,
  then it fails with `WRONG_CODE` and that user's failed-attempt count goes up by 1.
  Input that is not exactly 4 digits fails with `INVALID_FORMAT` and is not counted.
- AC-03-13: Given a user has 5 failed attempts since the current code was issued,
  when they try again, then it fails with `LOCKED`.
- AC-03-14: Given the window is closed, when anyone tries to check in, then it fails
  with `WINDOW_CLOSED`.
- AC-03-15: Given a user who is not confirmed for this breakfast, when they try to
  check in, then it fails with `NOT_CONFIRMED`.
- AC-03-16: Given a user has already arrived, when they check in again, then it fails
  with `ALREADY_ARRIVED` and nothing changes.

**Handover**
- AC-03-17: Given the holder has not checked in, when another confirmed user taps
  "I'm here" at or after 11:15:00 and before the window closes, then that user becomes
  the new holder and arrived, a new code is generated, and the old code stops working.
- AC-03-18: Given a tap "I'm here" by a non-holder before 11:15:00, then it fails with
  `CODE_REQUIRED` and no handover happens.
- AC-03-19: Given the holder has already checked in, then handover never happens;
  a non-holder's "I'm here" fails with `CODE_REQUIRED`.
- AC-03-20: Only the first qualifying tap triggers a handover; after that, other
  users' "I'm here" fails with `CODE_REQUIRED` and they need the new code.
- AC-03-20a: Given the holder leaves the breakfast during the window without having
  checked in, then a handover becomes possible immediately (no need to wait until
  11:15). A holder who already arrived and then leaves stays "arrived".
- AC-03-21: Given a handover happens, then every user's failed-attempt count resets to
  0 and locked users are unlocked.
- AC-03-22: Given the original holder arrives after a handover, then they are a normal
  participant and check in with the new code.

**Result at window close**
- AC-03-23: Given the window has closed, when the result is calculated, then every
  confirmed user is either "arrived" or "not arrived".
- AC-03-24: The breakfast is "held" if 3 or more users arrived, otherwise "not held".
  Group composition (the men-only rule) is not checked at this point.

## 5. Edge cases
- EC-03-1: Only one confirmed user → cannot happen; the 12 h check cancels breakfasts
  with fewer than 3 confirmed. The module still returns "not held" if given one.
- EC-03-2: Everyone is a first-timer → holder is random among all confirmed users.
- EC-03-3: Holder never comes and nobody taps "I'm here" at or after 11:15 → no
  handover; at window close everyone without a check-in is "not arrived".
- EC-03-4: Code with spaces or missing leading zeros ("42" for "0042") →
  `INVALID_FORMAT`, not counted as a failed attempt.
- EC-03-5: Actions exactly at 10:50:00 and 11:30:00 → window open (inclusive).
  11:30:01 → closed.
- EC-03-6: A user who left after confirming tries to check in → `NOT_CONFIRMED`.
- EC-03-7: All times are evaluated in Europe/Kyiv, including on DST change weekends.
- EC-03-8: Early arrivals while the holder is late must wait until 11:15 for a
  handover. Accepted for MVP; measured through the guardrail metric.

## 6. States (per confirmed user, during one breakfast)

| State in this spec | Same as in _core.md | Entered when | Leaves when |
|--------------------|---------------------|--------------|-------------|
| confirmed | confirmed | Confirmed before the 12 h deadline | Checks in → arrived; window closes → not arrived |
| arrived | arrived | Correct code, holder "I'm here", or handover | Final |
| not arrived | no-show | Window closed without check-in | Final (consequences: spec 04) |
| — | left | Left before the window | Not part of check-in; any action fails with `NOT_CONFIRMED` |

`locked` is not a membership state. It is a flag on a confirmed user (5 failed
attempts since the current code), cleared by a handover.

## 7. Data
| Field | Type | Rules |
|-------|------|-------|
| code | string | exactly 4 digits, regenerated on handover |
| createdAt | Date | when the current code was generated (CheckInCode in _core.md) |
| holderUserId | string | one per breakfast at a time (CheckInCode in _core.md) |
| revokedAt | Date or null | set on the old code when a handover replaces it |
| failedAttempts | number | on Membership (_core.md); since the current code; max 5; reset on handover |
| now | Date | passed in as a parameter — the module never reads the clock itself |

## 8. Out of scope
- No-show consequences (warnings, pauses) — spec 04.
- Storing anything in a database, API endpoints, screens, notifications.
- Showing the code on screen — a later UI spec.

## 9. Success metrics
- Primary: share of confirmed users who successfully check in at held breakfasts
  (target to set after first 4 weeks of real data).
- Guardrail: share of admin appeals where a user says they came but couldn't check in
  — should stay below 5% of check-ins.

## 10. Decisions log for this spec
- Best attendance record = most breakfasts attended, not attendance rate.
- Holder chosen at the 12 h check; re-chosen by ranking if they leave before 10:50.
- Handover from 11:15:00 (inclusive).
- 5-attempt lock; malformed input not counted; handover resets attempts and locks.
- A breakfast with 3+ arrived is held, regardless of group composition.
- Holder leaving during the window (before arrival) makes handover possible at once.
- Code generated at holder choice; regenerated only on handover.

# 03 — Check-in with group code (domain logic)

**Status:** approved (v6)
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

### 3.1 Principles
- Pure functions: each takes the current state, its input and `now`, and returns a
  **new state plus a result**. No mutation, no clock reads, no storage.
- Every function returns `{ ok: true, state, ... }` or `{ ok: false, state, reason }`.
  On failure the returned state equals the input state, except `failedAttempts`
  where AC-03-15 says so.

### 3.2 Caller responsibilities (not this module)
- Cancellation checks, including the men-only rule at the 12 h check, are done by the
  caller (cancellation logic, a later spec). `createCheckIn` is called only for a
  breakfast that passed the 12 h check; it re-checks only status and confirmed count
  (AC-03-1, AC-03-2) as a safety net.
- If members leave after the 12 h check and fewer than 3 stay confirmed, the breakfast
  is not cancelled; the result is decided by arrivals at close (AC-03-35).
- Group size upper bound (5) is enforced by matching, not by this module.

### 3.3 Functions

```ts
type Member = { userId: string; status: 'confirmed' | 'left' | 'arrived';
                attendedCount: number; failedAttempts: number };

type CheckInState = {
  breakfastId: string;
  startsAt: Date;                 // Europe/Kyiv
  members: Member[];
  holderUserId: string | null;   // null after the holder leaves during the window
  code: string;                   // 4 digits
  createdAt: Date;                // when the current code was generated
  revokedCodes: { code: string; revokedAt: Date }[];
  handoverDone: boolean;
};

createCheckIn(breakfast: { id; startsAt; status; members: { userId; status; attendedCount }[] },
              now: Date, random: () => number)
requestCode(state, userId, now)
checkInWithCode(state, userId, input: string, now)
tapImHere(state, userId, now, random)
leave(state, userId, now, random)
closeWindow(state, now)   // → per member: "arrived" | "no-show" (+ cause "not arrived" | "left"),
                          //   breakfast: "held" | "not held"
```
Exact type spellings are up to the developer; names, inputs and outputs are fixed.

### 3.4 Random source
- `random(): number` returns a number in [0, 1), like `Math.random`. Tests pass a
  fixed sequence.
- Tie-break: sort tied users by `userId` ascending, take index `floor(random() × count)`.
- Code: `floor(random() × 10000)`, padded with leading zeros to 4 digits.
- A new code must differ from the current code and every revoked code. If a draw
  collides, draw again (next `random()` call) until it doesn't.
- **Draw order:** `random()` is called only when needed, in this order:
  - `createCheckIn`: first the tie-break draw (only if there is a tie), then the code draw.
  - `leave` re-choosing a holder: the tie-break draw only (only if there is a tie).
  - `tapImHere` causing a handover: one draw for the new code.

### 3.5 Times (relative to `startsAt`, Europe/Kyiv; examples use 11:00)
- Window: from `startsAt − 10 min` (10:50:00) to `startsAt + 30 min` (11:30:00),
  both inclusive.
- Handover possible: from `startsAt + 15 min` (11:15:00) to `startsAt + 30 min`
  (11:30:00), both inclusive.

### 3.6 Failure reasons and validation order

| reason | When |
|--------|------|
| `BREAKFAST_CANCELLED` | `createCheckIn` on a breakfast whose status is `cancelled` |
| `NOT_ENOUGH_CONFIRMED` | `createCheckIn` with fewer than 3 confirmed members |
| `WINDOW_CLOSED` | Action outside the window. For `leave`: only after the window has closed (leaving before it opens is allowed) |
| `NOT_CONFIRMED` | User is not a confirmed member (unknown or `left`) |
| `ALREADY_ARRIVED` | User has already arrived |
| `LOCKED` | User has 5 failed attempts since the current code |
| `INVALID_FORMAT` | Input is not exactly 4 digits |
| `WRONG_CODE` | 4 digits, but not the current code |
| `NOT_HOLDER` | A non-holder requests the code |
| `CODE_REQUIRED` | A non-holder taps "I'm here" when no handover is possible |
| `CANNOT_LEAVE_AFTER_ARRIVAL` | An arrived user tries to leave |
| `WINDOW_OPEN` | `closeWindow` called before the window has closed |

"Digits" means ASCII 0–9 only: input must match `^[0-9]{4}$`.

First matching reason wins:
- `createCheckIn`: `BREAKFAST_CANCELLED` → `NOT_ENOUGH_CONFIRMED`.
- `checkInWithCode`: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `ALREADY_ARRIVED` → `LOCKED`
  → `INVALID_FORMAT` → `WRONG_CODE`.
- `tapImHere`: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `ALREADY_ARRIVED` → `LOCKED` →
  `CODE_REQUIRED`.
- `requestCode`: `WINDOW_CLOSED` → `NOT_HOLDER` (also for unknown users, `left` members,
  and everyone while `holderUserId` is null).
- `closeWindow`: `WINDOW_OPEN`.
- `leave`: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `CANNOT_LEAVE_AFTER_ARRIVAL`.

### 3.7 Mapping to _core.md
- Member status here → Membership status in _core.md: `confirmed` → confirmed,
  `arrived` → arrived, `left` → left.
- `closeWindow` reports no-shows in _core.md terms: "no-show" with cause "not arrived"
  (never checked in) or "left" (left after confirming).
- `code`, `holderUserId`, `createdAt` = the current CheckInCode record; each entry in
  `revokedCodes` = an earlier CheckInCode record with `revokedAt` set.

## 4. Test fixtures
Tests use this standard setup unless an AC says otherwise. Exact expected values per
test are derived by the developer from these fixtures.
- Breakfast `b1`, status `planned`, `startsAt` = 2026-12-05 11:00 Europe/Kyiv (Saturday).
- Members (all `confirmed`): `u1` attendedCount 5, `u2` 5, `u3` 2, `u4` 0.
- `random` returns, in order: 0.0, 0.0421, 0.9999, 0.5 … (tie u1/u2 → u1; code "0421";
  next code draw "9999").
- DST fixtures: `startsAt` = 2026-03-29 11:00 and 2026-10-25 11:00 Europe/Kyiv (the
  Sundays when clocks change). The window must still be 10:50:00–11:30:00 local time.

## 5. Acceptance criteria (one rule each)

**Setup**
- AC-03-1: Given a breakfast with status `cancelled`, when `createCheckIn` runs, then it
  fails with `BREAKFAST_CANCELLED`.
- AC-03-2: Given fewer than 3 confirmed members, when `createCheckIn` runs, then it
  fails with `NOT_ENOUGH_CONFIRMED`.
- AC-03-3: Given 3+ confirmed members, when `createCheckIn` runs at the 12 h check, then
  a holder is chosen from confirmed members only.
- AC-03-4: The holder is the confirmed member with the highest `attendedCount`.
- AC-03-5: Given a tie for the highest `attendedCount`, then the holder is picked by the
  tie-break rule (3.3).
- AC-03-6: When `createCheckIn` succeeds, then a 4-digit code (leading zeros allowed) is
  generated with the code rule (3.3).

**Window**
- AC-03-7: Given `now` is 10:50:00 or 11:30:00, then the window is open.
- AC-03-8: Given `now` is 10:49:59 or 11:30:01, then the window is closed.

**Seeing the code**
- AC-03-9: Given the window is open, when the holder calls `requestCode`, then the
  current code is returned.
- AC-03-10: Given the window is open, when a non-holder calls `requestCode`, then it
  fails with `NOT_HOLDER`.
- AC-03-11: Given the window is closed, when anyone calls `requestCode`, then it fails
  with `WINDOW_CLOSED`.

**Checking in**
- AC-03-12: Given the window is open, when the holder calls `tapImHere`, then the holder
  becomes `arrived`.
- AC-03-13: Given the window is open, when a confirmed member enters the current code,
  then they become `arrived`.
- AC-03-14: The current code is accepted at any time in the window until a handover
  replaces it.
- AC-03-15: Given a 4-digit input that is not the current code, then it fails with
  `WRONG_CODE` and that member's `failedAttempts` goes up by 1.
- AC-03-16: Given input that is not exactly 4 digits, then it fails with
  `INVALID_FORMAT` and `failedAttempts` does not change.
- AC-03-17: Given a member with 5 `failedAttempts`, when they enter any input or tap
  "I'm here", then it fails with `LOCKED`.
- AC-03-18: Given a member who is `left` or not in the breakfast, when they check in,
  then it fails with `NOT_CONFIRMED`.
- AC-03-19: Given an `arrived` member, when they check in again, then it fails with
  `ALREADY_ARRIVED`.
- AC-03-20: Given the window is closed, when anyone checks in, then it fails with
  `WINDOW_CLOSED`.

**Leaving**
- AC-03-21: Given `now` is 11:30:00 or earlier, when a confirmed member calls `leave`,
  then their status becomes `left`. (This module starts at the 12 h check, so under
  _core.md every `left` here is a no-show; consequences: spec 04.)
- AC-03-21a: Given `now` is after 11:30:00, when anyone calls `leave`, then it fails with
  `WINDOW_CLOSED`. A confirmed member who never checked in stays `confirmed` and is
  reported by `closeWindow` as "no-show" with cause "not arrived".
- AC-03-22: Given an `arrived` member calls `leave`, then it fails with
  `CANNOT_LEAVE_AFTER_ARRIVAL`.
- AC-03-23: Given the holder leaves before the window opens, then a new holder is chosen
  from the remaining confirmed members by AC-03-4 and AC-03-5, and the code stays the same.
- AC-03-24: Given the holder leaves during the window without having arrived, then
  `holderUserId` becomes null and `requestCode` fails with `NOT_HOLDER` for everyone.
- AC-03-24a: While `holderUserId` is null, the current code is still accepted, and a
  handover is possible immediately, even before 11:15:00.

**Handover**
- AC-03-25: Given the holder has not arrived and `now` is between 11:15:00 and 11:30:00,
  when a confirmed non-holder calls `tapImHere`, then they become holder and `arrived`.
- AC-03-26: When a handover happens, then a new code is generated (3.3) and the old one
  is added to `revokedCodes`.
- AC-03-27: Given a revoked code, when someone enters it, then it fails with `WRONG_CODE`.
- AC-03-28: When a handover happens, then every member's `failedAttempts` resets to 0.
- AC-03-29: Given `now` is before 11:15:00 and `holderUserId` is not null, when a
  non-holder calls `tapImHere`, then it fails with `CODE_REQUIRED`.
- AC-03-30: Given the holder has arrived, when a non-holder calls `tapImHere`, then it
  fails with `CODE_REQUIRED`.
- AC-03-31: Given a handover already happened, when another non-holder calls
  `tapImHere`, then it fails with `CODE_REQUIRED`.
- AC-03-32: Given the original holder returns after a handover, then they check in with
  the new code like any member.

**Result**
- AC-03-33: When `closeWindow` runs after 11:30:00, then each member is reported as
  "arrived" or "no-show" (cause "not arrived" or "left").
- AC-03-33a: Given `now` is 11:30:00 or earlier, when `closeWindow` runs, then it fails
  with `WINDOW_OPEN`.
- AC-03-34: Given 3 or more members arrived, then the breakfast is "held".
- AC-03-35: Given fewer than 3 members arrived, then the breakfast is "not held".
- AC-03-36: Group composition (men-only rule) is not checked by `closeWindow`.

## 6. Edge cases
- EC-03-1: Everyone is a first-timer → holder by tie-break among all confirmed members.
- EC-03-2: Holder never comes and nobody taps "I'm here" between 11:15 and 11:30 → no
  handover; everyone without a check-in is "not arrived".
- EC-03-3: Code with spaces or missing leading zeros ("42" for "0042") → `INVALID_FORMAT`.
- EC-03-4: Times are evaluated in Europe/Kyiv, including on DST change weekends.
- EC-03-5: Early arrivals while the holder is late wait until 11:15 for a handover.
  Accepted for MVP; measured through the guardrail metric.
- EC-03-6: A member locked after 5 wrong codes, while the holder has arrived, cannot
  check in for the rest of the breakfast. Intended: their recourse is an admin appeal
  (_core.md, admin role). A handover would unlock them, but locked members cannot
  trigger one.

## 7. Accepted risks (MVP)
- The holder confirms their own arrival without proof ("I'm here").
- The person who takes over at handover also confirms their own arrival without proof.
- A member can share the code with someone who is not at the table.
These are accepted because everyone else at the table needs the code, so a group can't
be "held" on self-reports alone unless 3 people collude. To be revisited with real data
(GPS is a later option — see decision 001).

## 8. States (per member, during one breakfast)

| State in this spec | _core.md Membership status | Entered when | Leaves when |
|--------------------|---------------------------|--------------|-------------|
| confirmed | confirmed | Confirmed before the 12 h deadline | arrived, left, or not arrived at close |
| arrived | arrived | Correct code, holder "I'm here", or handover | Final; cannot leave |
| left | left; reported as no-show (cause: left) | `leave` before arriving | Final (consequences: spec 04) |
| not arrived | no-show (cause: not arrived) | Window closed without check-in | Final (consequences: spec 04) |

`locked` is not a status: it is 5 `failedAttempts` on a confirmed member, cleared by a
handover.

## 9. Out of scope
- No-show consequences (warnings, pauses) — spec 04.
- Storing anything in a database, API endpoints, screens, notifications.
- Showing the code on screen — a later UI spec.

## 10. Success metrics
- Primary: share of confirmed users who successfully check in at held breakfasts
  (target to set after first 4 weeks of real data).
- Guardrail: share of admin appeals where a user says they came but couldn't check in
  — should stay below 5% of check-ins.

## 11. Decisions log for this spec
- Best attendance record = most breakfasts attended, not attendance rate.
- Holder chosen at the 12 h check; re-chosen by ranking if they leave before the window.
- Handover from 11:15:00 to 11:30:00 inclusive; immediately if the holder leaves
  during the window.
- 5-attempt lock; malformed input not counted; handover resets attempts.
- 3+ arrived = held, regardless of group composition.
- Code generated at holder choice; regenerated only on handover.
- Arrived members cannot leave; a confirmed member leaving after the 24 h check = no-show
  (as in _core.md).
- Nobody can leave after the window closes, so someone who never came is recorded as
  "not arrived", not "left" (v6).
- Self-report by holder and handover taker accepted as MVP risk.
- Men-only and other cancellation checks are the caller's job; the module only
  re-checks status and confirmed count.
- Holder leaving during the window: no one sees the code until a handover; the code
  still works.
- New codes never repeat the current or a revoked code.
- Locked members can't check in or trigger a handover; recourse is an admin appeal.
- No-shows are reported with a cause ("not arrived" or "left").

# 03 — Check-in with group code (domain logic)

**Status:** approved (v6.1)
**Depends on:** _core.md
**Must match:** /docs/api/openapi.yaml (leave and check-in endpoints)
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
  On failure the returned state equals the input state, except `failedAttempts` and
  `lockedUntil` where AC-03-15, AC-03-17 and AC-03-17b say so, and a due handover, which
  `tapImHere` keeps even when the tap itself fails (AC-03-30b).

### 3.2 Caller responsibilities (not this module)
- Cancellation checks, including the men-only rule at the 12 h check, are done by the
  caller (07-checks.md; the server spec of F-03 adds the call there). `createCheckIn` is called only for a
  breakfast that passed the 12 h check; it re-checks only status and confirmed count
  (AC-03-1, AC-03-2) as a safety net.
- If members leave after the 12 h check and fewer than 3 stay confirmed, the breakfast
  is not cancelled; the result is decided by arrivals at close (AC-03-35).
- Leaving before the 12 h check never reaches this module: those members are not in the
  state, so `closeWindow` does not report them. Whether that earlier leave was free or a
  no-show (24 h check, _core.md) is recorded when they leave, by a later spec. A `left`
  member in this state always left after the 12 h check, so it is always a no-show.
- Group size upper bound (5) is enforced by matching, not by this module.
- The module has no timer. The caller runs `applyDueHandover` with the same `now` before
  every `requestCode` and `checkInWithCode` call, and saves the result. `tapImHere` and
  `closeWindow` do this themselves.
- The API layer translates failure reasons into API error codes (e.g. `WINDOW_CLOSED` →
  `CHECKIN_NOT_OPEN`, `LOCKED` → `CHECKIN_LOCKED`, `INVALID_FORMAT` → `VALIDATION_ERROR`)
  and works out `attemptsLeft` and
  `retryAfter` from the state. Once a lock has expired, `attemptsLeft` is 5.

### 3.3 Functions

```ts
type Member = { userId: string; status: 'confirmed' | 'left' | 'arrived';
                attendedCount: number; failedAttempts: number;
                hereAt: Date | null;        // first "I'm here" tap or accepted code
                lockedUntil: Date | null };  // set by the 5th wrong code

type CheckInState = {
  breakfastId: string;
  startsAt: Date;                 // Europe/Kyiv
  members: Member[];
  holderUserId: string | null;   // null only when no confirmed or arrived member is left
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
applyDueHandover(state, now, random)   // returns the state unchanged if no handover is due
leave(state, userId, now, random)
closeWindow(state, now, random)   // → per member: "arrived" | "no-show" (+ cause "not arrived" | "left"),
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
  - A handover (in `applyDueHandover`, `tapImHere` or `closeWindow`): one draw for the new code.

### 3.5 Times (relative to `startsAt`, Europe/Kyiv; examples use 11:00)
- Window: from `startsAt − 10 min` (10:50:00) to `startsAt + 30 min` (11:30:00),
  both inclusive. All times are compared to the millisecond: 11:30:00.001 is closed.
- Handover possible: from `startsAt + 15 min` (11:15:00) to `startsAt + 30 min`
  (11:30:00), both inclusive.
- Leaving possible: until the breakfast starts. 10:59:59 is allowed, 11:00:00 is not.
- Lock: 3 minutes from the 5th wrong code. Wrong at 11:05:00 → locked until 11:08:00;
  at 11:08:00 the member can enter codes again.

### 3.6 Failure reasons and validation order

| reason | When |
|--------|------|
| `BREAKFAST_CANCELLED` | `createCheckIn` on a breakfast whose status is `cancelled` |
| `NOT_ENOUGH_CONFIRMED` | `createCheckIn` with fewer than 3 confirmed members |
| `WINDOW_CLOSED` | Check-in action outside the window |
| `ALREADY_STARTED` | `leave` at or after `startsAt` |
| `NOT_CONFIRMED` | User is not a confirmed member (unknown or `left`) |
| `ALREADY_ARRIVED` | User has already arrived |
| `LOCKED` | User enters a code while locked (`now` is before `lockedUntil`) |
| `INVALID_FORMAT` | Input is not exactly 4 digits |
| `WRONG_CODE` | 4 digits, but not the current code |
| `NOT_HOLDER` | A non-holder requests the code |
| `CANNOT_LEAVE_AFTER_ARRIVAL` | An arrived user tries to leave |
| `WINDOW_OPEN` | `closeWindow` called before the window has closed |

"Digits" means ASCII 0–9 only: input must match `^[0-9]{4}$`.

First matching reason wins:
- `createCheckIn`: `BREAKFAST_CANCELLED` → `NOT_ENOUGH_CONFIRMED`.
- `checkInWithCode`: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `ALREADY_ARRIVED` → `LOCKED`
  → `INVALID_FORMAT` → `WRONG_CODE`.
- `tapImHere`: `WINDOW_CLOSED` → `NOT_CONFIRMED` → `ALREADY_ARRIVED`.
- `requestCode`: `WINDOW_CLOSED` → `NOT_HOLDER` (also for unknown users, `left` members,
  and everyone while `holderUserId` is null).
- `closeWindow`: `WINDOW_OPEN`.
- `leave`: `ALREADY_STARTED` → `NOT_CONFIRMED` → `CANNOT_LEAVE_AFTER_ARRIVAL`.

### 3.7 Mapping to _core.md
- Member status here → Membership status in _core.md: `confirmed` → confirmed,
  `arrived` → arrived, `left` → left.
- `closeWindow` reports no-shows in _core.md terms: "no-show" with cause "not arrived"
  (never checked in) or "left" (left after the 12 h check).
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
- AC-03-3: Given 3 members with status `confirmed`, one `joined` and one `left`, when
  `createCheckIn` runs, then the state contains only the 3 confirmed members, and the
  holder is one of them.
- AC-03-4: The holder is the confirmed member with the highest `attendedCount`.
- AC-03-5: Given a tie for the highest `attendedCount`, then the holder is picked by the
  tie-break rule (3.4).
- AC-03-6: When `createCheckIn` succeeds, then a 4-digit code (leading zeros allowed) is
  generated with the code rule (3.4).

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
- AC-03-12: Given the window is open and no handover is due, when the holder calls
  `tapImHere`, then the holder becomes `arrived`.
- AC-03-12a: Given a handover is due, when the old holder calls `tapImHere`, then the
  handover happens first, and the old holder gets in line (`hereAt` is set) and stays
  `confirmed` until they enter the new code.
- AC-03-13: Given the window is open, when a confirmed member enters the current code,
  then they become `arrived`.
- AC-03-14: The current code is accepted at any time in the window until a handover
  replaces it.
- AC-03-15: Given a 4-digit input that is not the current code, then it fails with
  `WRONG_CODE` and that member's `failedAttempts` goes up by 1.
- AC-03-16: Given input that is not exactly 4 digits, then it fails with
  `INVALID_FORMAT` and `failedAttempts` does not change.
- AC-03-17: Given `u3` has 4 `failedAttempts`, when `u3` enters a wrong 4-digit code at
  11:05:00, then it fails with `WRONG_CODE`, `failedAttempts` is 5 and `lockedUntil` is
  11:08:00.
- AC-03-17a: Given `now` is before `lockedUntil`, when the member enters any input, then it
  fails with `LOCKED` and nothing in the state changes.
- AC-03-17b: Given `now` is at or after `lockedUntil`, when the member enters a 4-digit
  code, then `failedAttempts` first resets to 0 and `lockedUntil` to null, and the code is checked as
  usual (5 new attempts). Input that is not 4 digits still fails with `INVALID_FORMAT` and
  changes nothing.
- AC-03-17c: Given `u3` is locked until 11:08:00, when `u3` calls `tapImHere` at 11:06:00,
  then it succeeds, `hereAt` is 11:06:00 and `lockedUntil` does not change. The lock
  applies only to entering codes.
- AC-03-18: Given a member who is `left` or not in the breakfast, when they check in,
  then it fails with `NOT_CONFIRMED`.
- AC-03-19: Given an `arrived` member, when they check in again, then it fails with
  `ALREADY_ARRIVED`.
- AC-03-20: Given the window is closed, when anyone checks in, then it fails with
  `WINDOW_CLOSED`.

**Saying "I'm here"**
- AC-03-37: Given the window is open, when a confirmed non-holder calls `tapImHere` and no
  handover is due, then it succeeds: `hereAt` is set to `now` and they stay `confirmed`
  until they enter the code.
- AC-03-38: Given a confirmed member who already tapped, when they tap again, then it
  succeeds and `hereAt` keeps its first value.
- AC-03-39: When a member becomes `arrived` and `hereAt` is null, then `hereAt` is set
  to `now`.

**Leaving**
- AC-03-21: Given `now` is before 11:00:00, when a confirmed member calls `leave`, then
  their status becomes `left`. (This module starts at the 12 h check, so under _core.md
  every `left` here is a no-show; consequences: spec 04.)
- AC-03-21a: Given `now` is 11:00:00 or later, when anyone calls `leave`, then it fails
  with `ALREADY_STARTED`.
- AC-03-22: Given `now` is before 11:00:00 and the member is `arrived`, when they call
  `leave`, then it fails with `CANNOT_LEAVE_AFTER_ARRIVAL`.
- AC-03-23: Given the holder leaves, then a new holder is chosen from the remaining
  confirmed and arrived members by the highest `attendedCount` and the tie-break rule
  (3.4), and the code stays the same.
- AC-03-24: Given the new holder chosen in AC-03-23 is `confirmed` and has `hereAt` set,
  then they become `arrived`.
- AC-03-24a: Given the holder leaves and no confirmed or arrived member remains, then
  `holderUserId` becomes null.

**Handover**
- AC-03-25: A handover is due when `now` is between 11:15:00 and 11:30:00, the holder has
  not arrived, no handover has happened yet, and at least one other confirmed or arrived
  member is in line (`hereAt` is set). Being in line is judged when the function runs. At
  11:14:59 it is never due; a `left` member never counts.
- AC-03-25a: Given a handover is due, when `applyDueHandover` runs, then the member with the
  earliest `hereAt` (same time: lowest `userId`) becomes holder and `arrived`.
- AC-03-26: When a handover happens, then a new code is generated (3.4) and the old one
  is added to `revokedCodes`.
- AC-03-27: Given a revoked code, when someone enters it, then it fails with `WRONG_CODE`.
- AC-03-28: When a handover happens, then every member's `failedAttempts` resets to 0 and
  `lockedUntil` to null.
- AC-03-29: Given no handover is due, when `applyDueHandover` runs, then the state is
  returned unchanged.
- AC-03-30: Given the holder has not arrived and nobody is in line, when a confirmed
  non-holder calls `tapImHere` at 11:16:00, then the handover happens in that same call
  and they become holder and `arrived`.
- AC-03-30a: Given a handover is already due, when anyone calls `tapImHere`, then that
  handover happens first and the tap is applied to the new state. If the tapping member
  was `confirmed` and became holder this way, the call succeeds. If they had already
  arrived before the call, it fails with `ALREADY_ARRIVED`, even if they became holder,
  and the returned state still includes the handover (AC-03-30b).
- AC-03-30b: Given a handover is already due, when `tapImHere` is called by someone whose tap
  fails with `NOT_CONFIRMED` or `ALREADY_ARRIVED`, then the call fails with that reason and
  the returned state includes the handover. With `WINDOW_CLOSED` nothing changes.
- AC-03-31: Given a handover already happened and another member is in line, when
  `applyDueHandover` runs at 11:20:00, then the state is returned unchanged.
- AC-03-32: Given the original holder comes after a handover, then they check in with the
  new code like any member.

**Result**
- AC-03-33: When `closeWindow` runs after 11:30:00, then each member is reported as
  "arrived" or "no-show" (cause "not arrived" or "left").
- AC-03-33b: Given `u2` has been in line since 11:10:00, the holder has not arrived and no call
  applied the handover, when `closeWindow` runs at 11:30:01, then it first applies that
  handover as of 11:30:00, and `u2` is reported as "arrived". The returned state includes
  the handover; `closeWindow` changes nothing else in the state.
- AC-03-33a: Given `now` is 11:30:00 or earlier, when `closeWindow` runs, then it fails
  with `WINDOW_OPEN`.
- AC-03-34: Given 3 or more members arrived, then the breakfast is "held".
- AC-03-35: Given fewer than 3 members arrived, then the breakfast is "not held".
- AC-03-36: Group composition (men-only rule) is not checked by `closeWindow`.

## 6. Edge cases
- EC-03-1: Everyone is a first-timer → holder by tie-break among all confirmed members.
- EC-03-2: Holder never comes and nobody taps "I'm here" by 11:30 → no handover; everyone
  without a check-in is "not arrived".
- EC-03-3: Code with spaces or missing leading zeros ("42" for "0042") → `INVALID_FORMAT`.
- EC-03-4: Times are evaluated in Europe/Kyiv, including on DST change weekends.
- EC-03-5: Early arrivals while the holder is late tap "I'm here" and wait in line until
  11:15. Accepted for MVP; measured through the guardrail metric.
- EC-03-6: A member whose lock ends after 11:30 cannot check in any more and is recorded as
  "not arrived". Accepted: their recourse is an admin appeal (_core.md, admin role).
- EC-03-7: Holder is at the table and shows the code but never taps "I'm here" → from 11:15
  the code passes to the first member who arrived or tapped, and a new code replaces the
  old one. Intended: the old holder never confirmed being there. They check in with the
  new code.
- EC-03-8: Holder comes at 11:15 or later and nobody is in line → they tap "I'm here", stay
  holder and become `arrived`.

## 7. Accepted risks (MVP)
- The holder confirms their own arrival without proof ("I'm here").
- The person who takes over at handover also confirms their own arrival without proof. So
  does a member who tapped "I'm here" and becomes holder because the holder left.
- A member can share the code with someone who is not at the table. This includes a holder
  who saw the code from 10:50 and then left.
These are accepted because everyone else at the table needs the code, so a group can't
be "held" on self-reports alone unless 3 people collude. To be revisited with real data
(GPS is a later option — see decision 001).

## 8. States (per member, during one breakfast)

| State in this spec | _core.md Membership status | Entered when | Leaves when |
|--------------------|---------------------------|--------------|-------------|
| confirmed | confirmed | Confirmed before the 12 h deadline | arrived, left (before the start), or not arrived at close |
| arrived | arrived | Correct code, holder "I'm here", or handover | Final; cannot leave |
| left | left; reported as no-show (cause: left) | `leave` before the start | Final (consequences: spec 04) |
| not arrived | no-show (cause: not arrived) | Window closed without check-in | Final (consequences: spec 04) |

`locked` and "in line" are not statuses. Locked = `now` is before `lockedUntil`, cleared
after 3 minutes or by a handover. In line = `hereAt` is set.

## 9. Out of scope
- No-show consequences (warnings, pauses) — spec 04.
- Storing anything in a database, API endpoints, screens, notifications.
- Showing the code on screen — a later UI spec.
- Reporting that the holder is not at the venue — not in the API spec yet; a later spec.

## 10. Success metrics
- Primary: share of confirmed users who successfully check in at held breakfasts
  (target to set after first 4 weeks of real data).
- Guardrail: share of admin appeals where a user says they came but couldn't check in
  — should stay below 5% of check-ins.

## 11. Decisions log for this spec
- Best attendance record = most breakfasts attended, not attendance rate.
- Holder chosen at the 12 h check; re-chosen by ranking if they leave before the start.
- Handover from 11:15:00 to 11:30:00 inclusive, to the first person in line.
- 5 wrong codes = 3-minute lock on entering codes, then 5 new attempts; malformed input
  not counted; handover resets attempts and unlocks.
- Anyone confirmed can tap "I'm here" during the window; non-holders get in line.
- 3+ arrived = held, regardless of group composition.
- Code generated at holder choice; regenerated only on handover.
- Arrived members cannot leave; a confirmed member leaving after the 24 h check = no-show
  (as in _core.md).
- Nobody can leave once the breakfast has started, so someone who never came is recorded
  as "not arrived", not "left".
- Self-report by holder and handover taker accepted as MVP risk.
- Men-only and other cancellation checks are the caller's job; the module only
  re-checks status and confirmed count.
- New codes never repeat the current or a revoked code.
- No-shows are reported with a cause ("not arrived" or "left").
- v6: leaving, the lock and "I'm here" now follow the User API spec.
- v6.1: a member who had already arrived always gets `ALREADY_ARRIVED` from "I'm here".

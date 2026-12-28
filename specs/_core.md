# Razom — core definitions

Shared terms, roles and rules used by every feature spec.
Feature specs reference this file instead of repeating it.
If a feature spec contradicts this file, this file wins until the conflict is resolved.

**Status:** ready

## 1. Product in one line
Razom matches people into small mixed groups (3–5) who meet for breakfast in Odesa,
so they can meet new people offline.

## 2. Glossary

| Term | Definition |
|------|------------|
| **Account** | What the first successful sign-in creates (spec 01). Belongs to one phone number or one sign-in email address. |
| **User** | A person with an account and a completed profile (first name, birth date, gender, email, 3–7 interests, photo; spec 02). The `users` table also holds accounts whose profile is not finished. |
| **Breakfast** | One planned meetup: one group, one venue, one date and start time. |
| **Group** | The users assigned to one breakfast. Size 3–5. |
| **Join** | A user taps "Join" and is placed into the nearest suitable breakfast, or into a new one (spec 05). |
| **Joined** | State of a user who joined a breakfast and has not left it. |
| **Confirm** | A joined user confirms they will come. Allowed until 12 h before start. |
| **Confirmed** | State of a user who confirmed. Only confirmed users can check in. |
| **Breakfast window** | From 10 min before start to 30 min after start. |
| **Check-in** | A confirmed user proves arrival at the venue during the breakfast window. |
| **Code holder** | The one confirmed user per breakfast who sees the 4-digit check-in code. Chosen at the 12 h check (spec 03). |
| **Arrived** | State of a confirmed user whose check-in succeeded. |
| **Held breakfast** | A breakfast that was not cancelled and has at least 3 arrived users. Group composition is checked only at the 12 h check, not after the meetup. |
| **Scheduled breakfast** | A breakfast that passed the 24 h check (spec 07). Nobody can join it any more. |
| **Confirmed breakfast** | A breakfast that passed the 12 h check (spec 07) and will take place. Not the same as a confirmed user. |
| **Cancelled breakfast** | A breakfast stopped by one of the cancellation checks. No charge, no effect on attendance record. |
| **No-show** | A confirmed user who did not check in during the window ("not arrived" in spec 03), or who left after the 24 h check. |
| **Attendance record** | Per user: number of breakfasts attended (arrived) and number of no-shows. "Best attendance record" = most breakfasts attended. |
| **First-timer** | A user with no attended breakfasts and no no-shows. |
| **Pause** | A period when a user cannot join breakfasts. |
| **Report** | A complaint one user files about another member of their group. |
| **Event** | A record that one funnel step happened, for example "joined" or "held". Used only for measuring (spec 13). |

## 3. Roles

| Role | Can |
|------|-----|
| **Account without a finished profile** | Sign in, sign out, fill the profile |
| **User** | Change the profile, join, confirm, leave, check in, rate, report |
| **Code holder** | Everything a user can, plus see the check-in code during the window |
| **Admin** | Pick venues, review no-show appeals, review reports, pause or remove users |

## 4. Global rules

- **City:** Odesa, city center only (at launch).
- **Time zone:** all times are Europe/Kyiv.
- **Slots:** Saturday or Sunday, 11:00.
- **Group size:** 3–5 users.
- **Group composition:** at most 3 women and at most 3 men (spec 05), and at least 1 woman. Women-only groups are allowed, so they have 3 people.
  Men-only groups do not go ahead. Default target mix: 3 women + 2 men or 2 women + 3 men.
- **Frequency:** one join per user and breakfast week (Monday to Sunday), also after leaving.
  A cancelled breakfast does not count (spec 05).
- **Venue:** chosen by admin; venue name sent to the group 24 h before start.
- **Cancellation checks:**
  - 24 h before start: cancel if fewer than 3 joined.
  - 12 h before start: cancel if fewer than 3 confirmed, or if the confirmed group is men-only.
- **Not confirming** by the 12 h deadline is not a no-show; the user just loses the spot.
- **Leaving** is free until the 24 h check, even for a confirmed user. After the 24 h check,
  a confirmed user who leaves counts as a no-show; a user who has not confirmed does not.
  An arrived member cannot leave, and nobody can leave once the breakfast has started.
- **Payment:** everyone pays for their own order at the venue.
- **Privacy:** member names are not shown when leaving a group; only when reporting.
- **Languages:** Ukrainian and English. New users see Ukrainian until they switch. Every text a
  user can see comes from the message files in both languages, never from the code (spec 14).
  Two exceptions: the sign-in message in Telegram, which Telegram writes itself (spec 01), and dates,
  times and numbers, which the standard `Intl` formatter writes in the language of the page.

## 5. Main entities

| Entity | Key fields |
|--------|-----------|
| User | id, signInMethod (telegram / email), phone (null for email accounts), email, firstName, birthDate (others see only the age), gender, interests, jobLine, icebreakers, language, profileCompletedAt, pausedUntil, removedAt (empty = not removed) |
| Photo | id, userId, data, createdAt |
| SignInCode | id, method, address, codeHash, ipHash, status (sending / sent / failed), wrongAttempts, createdAt, usedAt |
| Session | tokenHash, userId, createdAt, expiresAt |
| AttendanceRecord | userId, attendedCount, noShowCount, consecutiveAttended |
| Breakfast | id, venueId, startsAt (Europe/Kyiv), status (forming / scheduled / confirmed / in_progress / held / not_held / cancelled), cancelReason, createdAt |
| Membership | id, breakfastId, userId, status (joined / confirmed / left / lost_spot / arrived / no_show), joinedAt, confirmedAt, leftAt, hereAt, arrivedAt, failedAttempts, lockedUntil |
| CheckInCode | breakfastId, code, holderUserId (null if every member left), createdAt, revokedAt (set when a handover replaces it) |
| Venue | id, name, address |
| Report | id, breakfastId, reporterId, reportedId, reason, createdAt |
| Event | id, name, userId, breakfastId, rating, occurredAt |

## 6. Out of scope for MVP
Air-raid alert rules, payment screen, venue partnerships, native apps.

# 13 — Event log

**Status:** ready (v1)
**Depends on:** _core.md, 00-database-connection.md
**Decision note:** /decisions/003-event-log.md
**FRS item:** F-13 (FR-13.1, FR-13.2)
**Jira:** RAZ-14

## 1. Goal
Give every later feature one simple way to record a funnel step, so that the six BRD objectives
can be measured. This spec builds the table and the function. Nothing calls the function yet.

## 2. User stories
- US-13-1: As the product owner, I want every funnel step saved with its time, so that I can see
  where people drop out and whether they come back.
- US-13-2: As a user, I want my action to work even if the event cannot be saved.

## 3. The events
Only these 13 names exist. "Yes" = required, "no" = must not be given.

| Name | Recorded when | User ID | Breakfast ID | Rating |
|---|---|---|---|---|
| `code_verified` | a sign-in code was accepted (every sign-in, not only the first) | yes | no | no |
| `profile_completed` | the profile became complete for the first time | yes | no | no |
| `joined` | the user joined a breakfast | yes | yes | no |
| `confirmed` | the user confirmed | yes | yes | no |
| `left` | the user left a breakfast, at any time | yes | yes | no |
| `removed_unconfirmed` | the user was removed at the 12 h check for not confirming | yes | yes | no |
| `cancelled` | the breakfast was cancelled | no | yes | no |
| `venue_revealed` | the venue was sent to the group | no | yes | no |
| `checked_in` | the user became arrived | yes | yes | no |
| `no_show` | a no-show was recorded, at the close of the window or on a late leave | yes | yes | no |
| `held` | the window closed and the breakfast counts as held | no | yes | no |
| `rated` | the user rated the breakfast | yes | yes | yes |
| `reported` | the user reported someone; the user ID is the reporter's | yes | yes | no |

- `cancelled`, `venue_revealed` and `held` are about the whole breakfast: one event per breakfast.
  The feature that records them makes sure of that, not `logEvent`.
- A user who leaves after the 24 h check with a no-show gets two events: `left` and `no_show`.
- The reported person is never stored in an event, because reports are confidential (FR-11.4).
- Each feature spec says where its events are recorded. This spec only fixes names and fields.

## 4. The table
Table `events`, defined in `src/db/schema.ts`, with one new migration made by
`npx drizzle-kit generate`.

| Column | Type | Rules |
|---|---|---|
| `id` | bigint, generated always as identity | primary key |
| `name` | text | not null |
| `user_id` | text | null allowed |
| `breakfast_id` | text | null allowed |
| `rating` | smallint | null allowed |
| `occurred_at` | timestamptz | not null, default `now()` |

- There is no column for free text, so names, phone numbers, emails, birth dates and comments
  have no place to go. Don't add one.
- No foreign keys: the user and breakfast tables don't exist yet.
- No extra indexes: the table stays small during the MVP.

## 5. The function
`logEvent(event)` in `src/lib/events/`. The feature calls it on the server, **after** its own
change is saved and outside its database transaction, and awaits it.

1. **Check.** The name is in the list, and the fields match its row in section 3. An ID is 1–64
   characters, only letters, digits, `_` and `-`. A rating is a whole number from 1 to 5.
   `undefined` and `null` both mean "not given". A field that section 3 doesn't know, such as
   `email`, makes the check fail. A value of the wrong type, such as `"4"` as a rating, too.
   TypeScript types enforce the name and fields too, so most mistakes fail before the code runs.
2. **Save** one row. The database sets `occurred_at`, the moment of saving.
3. **Never disturb the caller.** The function returns nothing and never throws. It waits for
   the database for at most 2 seconds, so a user action can take that much longer in the worst case.

| Situation | Saved | Server log |
|---|---|---|
| All good | yes | nothing |
| The check fails | no | `Event rejected` |
| The database fails | no | `Event not saved` |
| No answer after 2 seconds | not known | `Event not saved` |
| No database is configured (prod for now) | no | nothing |

The log lines are exactly these texts. They never contain the event, an ID or the error message.
A lost event is not retried: the main tables stay the source of truth.

## 6. How the events answer the BRD objectives
For the reviewer and for later reports; there is nothing to build here. An "attendance" is a
different (user, breakfast) pair with `checked_in`. Days and weeks are in Europe/Kyiv time, and a
week starts on Monday.

| Objective | Calculation |
|---|---|
| O1 Repeat attendance | Of the users whose first attendance is at least 28 days ago, the share with an attendance at another breakfast within 28 days after the first |
| O2 Completed profiles | Different users with `profile_completed` |
| O3 Breakfasts held | Different breakfasts with `held` |
| O4 No-show rate | Pairs with `no_show` ÷ pairs with `no_show` or `checked_in`, without cancelled breakfasts |
| O5 Average rating | Average `rating` of `rated` events |
| O6 Paid-launch threshold | Active users: different users with `joined` in the last 28 days. Joins held: (user, breakfast) pairs with `joined` whose breakfast has `held` ÷ all pairs with `joined`, per week of the join, counted once those breakfasts are over. Threshold: about 150 active users and at least 80% held, 4 weeks in a row (FR-16.2) |

If an admin voids no-shows (FR-12.3), O4 will need one more event. The admin spec decides that.

## 7. Acceptance criteria
"Test" = automated test with a fake database. "Manual" = checked by Valerii on dev.

- AC-13-1 (test): Given a valid event for each of the 13 names, when `logEvent` is called, then
  exactly one row is saved with that name and the given user ID, breakfast ID and rating, and
  null in the other columns.
- AC-13-2 (test): Given a name that is not in the list, when `logEvent` is called, then nothing
  is saved and the log is exactly `Event rejected`.
- AC-13-3 (test, skipping the TypeScript types with a cast): For each of the 13 names, given a
  required field is missing, a "no" field is present or an unknown field `email` is present, when `logEvent` is called, then nothing is saved and the log is exactly
  `Event rejected`.
- AC-13-4 (test): Given an ID that is an email address, a phone number starting with `+`, a text
  with a space, an empty text or 65 characters long, when `logEvent` is called, then nothing is
  saved and the log is exactly `Event rejected`. Given an ID of 1 or 64 allowed characters, then
  the row is saved.
- AC-13-5 (test): Given a `rated` event with a rating of 0, 6, 4.5 or the text `"4"`, then nothing is saved and
  the log is exactly `Event rejected`. Given 1 or 5, then the row is saved.
- AC-13-6 (test): Given the database fails with an error that contains a connection string, when
  `logEvent` is called, then it finishes without throwing and the log is exactly
  `Event not saved`.
- AC-13-7 (test): Given the database has not answered after 2 seconds, then `logEvent` finishes
  without throwing and the log is exactly `Event not saved`. If the database fails after that,
  nothing is thrown and nothing more is logged.
- AC-13-8 (test): Given `DATABASE_URL` is missing or empty, when `logEvent` is called, then it
  finishes without throwing, no connection is attempted and nothing is logged.
- AC-13-9 (test): The `events` table in `src/db/schema.ts` has exactly the six columns of
  section 4, with those types and null rules.
- AC-13-10 (test): The new migration file has one `CREATE TABLE` statement, for `events`, and no
  `ALTER`, `DROP`, `INSERT`, `UPDATE` or `DELETE`.
- AC-13-11 (manual): Given the PR is merged into `dev` and deployed, then the Vercel build log
  shows "Migrations applied", Neon shows an empty `events` table, and `/api/health` on dev still
  shows `{"database":"ok"}`.

## 8. Edge cases
- EC-13-1: A user leaves and joins the same breakfast again → two `joined` events. Correct: the
  calculations count different pairs. Covered by section 6, no test.
- EC-13-2: The answer comes after 2 seconds but the row was saved → the log says
  `Event not saved` although it was. Accepted; this is why the table says "not known".
- EC-13-3: The same scheduled check runs twice → `logEvent` saves what it is given. The feature
  that runs the check makes sure it records its event once. No test here.

## 9. States
None. An event is never changed or deleted by the app.

## 10. Out of scope
- Calling `logEvent` anywhere. Each feature adds its own events when it is built.
- Dashboards and reports.
- Taps, page views and anything recorded in the browser.
- Reading events through the API.

## 11. Success metrics
- Primary: AC-13-11 passes on the first deployment after the merge.
- Guardrail: the existing pages and `/api/health` work as before.

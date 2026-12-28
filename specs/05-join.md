# 05 — Joining and matching

**Status:** ready (v1)
**Depends on:** _core.md, 01-sign-in.md, 02-profile.md, 13-event-log.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.6.0 (`joinBreakfast`, `listMyBreakfasts`, `getBreakfast`, `getPhoto`)
**FRS item:** F-05 (FR-05.1 to FR-05.7), FR-02.5
**Jira:** RAZ-6

## 1. Goal
One tap on Join puts a user into the nearest suitable breakfast, and the members of a group can see
each other. This spec is the server part. The screens (FR-05.8, FR-05.9) get their own spec.

## 2. User stories
- US-05-1: As a user, I want to join with one tap, so that I don't have to choose a group or a date.
- US-05-2: As a member, I want to see who else is in my group, so that I know whom I will meet.
- US-05-3: As a product owner, I want groups to fill up before new ones start, so that fewer
  breakfasts are cancelled.

## 3. Words used here
- **Active member:** a member whose status is `joined`, `confirmed`, `arrived` or `no_show`. A member
  who is `left` or `lost_spot` is not active and takes no spot. Whoever leaves is stored as `left`, also after the
  24 h check; the no-show that this can cause is counted separately (F-04). `no_show` as a status
  is set only when the breakfast window closes.
- **Slot:** a Saturday or Sunday at 11:00 in Kyiv.
- **Breakfast week:** Monday 00:00 to Sunday 24:00 in Kyiv.
- **Over:** the breakfast window has closed (30 minutes after the start).
- "24 hours before" and "48 hours before" are real hours, also on the weekends when the clocks change.

All times come from the same clock that tests can set, also the saved `created_at` and `joined_at`. "Over" depends
only on the time, never on the status.

## 4. `POST /breakfasts/join`
No body; anything sent is ignored.

### 4.1 Checks, in this order

| # | Situation | Answer |
|---|---|---|
| 1 | Not signed in, or the account is removed | 401 `UNAUTHORIZED` or 403 `ACCOUNT_REMOVED`, as in spec 01 |
| 2 | The profile is not complete (spec 02, section 4) | 422 `PROFILE_INCOMPLETE` |
| 3 | The user is an active member of a breakfast that is not cancelled and not over | 409 `ALREADY_JOINED` |
| 4 | The weekly limit (4.2) is reached | 409 `WEEKLY_LIMIT_REACHED` with `nextAvailableWeek` |
| 5 | All good | 201 with the `Breakfast` (section 5) |

### 4.2 The weekly limit
- Every breakfast the user ever joined counts for its breakfast week, also if the user left it or lost
  the spot. A cancelled breakfast does not count.
- The limit is reached if a counted breakfast is in the current breakfast week or in a later one.
- `nextAvailableWeek` is the Saturday, as `YYYY-MM-DD`, of the week after the latest counted
  breakfast. The user can join again from the Monday of that week.

Example: a user joins for Saturday 9 January and leaves on Tuesday. Until Sunday evening the answer is
`WEEKLY_LIMIT_REACHED` with `2027-01-16`. From Monday 11 January the user can join again.

### 4.3 Choosing the breakfast
A breakfast is **suitable** if all of this is true:
- its status is `forming` and it starts more than 24 hours from now (exactly 24 hours is too late);
- it has fewer than 5 active members;
- it has fewer than 3 active members of the user's gender;
- no active member has reported the user or was reported by the user.

From the suitable ones the server takes the first by this order:
1. the earliest start;
2. the most active members;
3. the most shared interests: how many of the user's interests at least one active member also has. With the
   user's `coffee`, `books`, `yoga` and members with `coffee` and `coffee`, `books`, that is 2;
4. the one that was created first; if that is equal too, the smaller ID.

If none is suitable, the server creates a breakfast with this user in it, at the first slot that starts 48 hours
or more from now. Joining closes 24 hours before the start, so a new group has at least 24 hours
to find people. A slot can have any number of breakfasts.

In a normal week that means the table below. In the two weeks when the clocks change, the 48 hours decide
(AC-05-14).

| Join is tapped | A new breakfast is created for |
|---|---|
| Monday to Thursday 11:00, included | this Saturday |
| after Thursday 11:00, to Friday 11:00, included | this Sunday |
| after Friday 11:00 | the next Saturday |

An existing breakfast can still be joined until 24 hours before its start.

The reports come with F-11. Until then nobody has reported anyone. The choice is one pure function that
gets the user, the open breakfasts, the IDs of the people to keep apart and the time, so F-11 only has
to supply the IDs.

### 4.4 Saving
- Checks 3 and 4, the choice and the saving are one transaction, and joins run one after another. Two joins at the
  same moment can therefore never overfill a group, break the gender rule, create two breakfasts
  where one is enough, or put one user into two breakfasts.
- After saving, the server calls `logEvent({ name: "joined", userId, breakfastId })` once. If that fails,
  the user has still joined.

## 5. Reading breakfasts
The fields are those of `Breakfast`, `BreakfastSummary` and `Member` in `openapi.yaml`.

### 5.1 `GET /breakfasts/{id}`

| # | Situation | Answer |
|---|---|---|
| 1 | Not signed in, or the account is removed | as in 4.1 |
| 2 | Unknown ID, or a text that is not an ID | 404 `NOT_FOUND` |
| 3 | The user is not an active member | 403 `NOT_A_MEMBER` |
| 4 | All good | 200 with the `Breakfast` |

- `members` are the active members, the user included, in the order they joined (`joined_at`, then `id`).
- `memberId` is the ID of the membership, never the user's ID.
- `age` is the age today, as in spec 02.
- `photoUrl` is the address of the member's photo; section 5.3 lets the group open it.
- Members never get another member's phone, email, birth date, gender or user ID (FR-02.5).
- `confirmDeadline` is 12 hours before the start.
- A cancelled breakfast can still be opened by its active members.
- `venue` is always `null` until F-08. `cancelReason` is `null` unless the breakfast is cancelled (07-checks.md, section 6).

### 5.2 `GET /me/breakfasts`
- `upcoming`: breakfasts where the user is an active member and that are not cancelled and not over. By 4.1 there
  is at most one.
- `past`: all breakfasts of the user that are over, with any `myStatus`, also `left` and `lost_spot`, the latest start first. For
  those two the summary is all the user can see; `GET /breakfasts/{id}` gives 403.
- A breakfast that the user left, or that was cancelled, is in neither list until it is over.
- How a user learns that the breakfast was cancelled: 07-checks.md, section 7.
- `membersCount` counts the active members.

### 5.3 `GET /photos/{id}`
Besides the owner, a user can now open the photo if both are active members of the same breakfast.
Everyone else still gets 404. The headers and the 304 answer stay as in spec 02, and access is still checked first,
every time.

## 6. Answers in general
- 503 `SERVICE_UNAVAILABLE` without a database or when it fails, for all endpoints, as in spec 02. One log line, exactly
  `Breakfast request failed`; for the photo it stays `Profile request failed`. No log line has
  personal data or the text of an exception.
- Every answer except the photo has `Cache-Control: no-store`.

## 7. Data
One new migration.

Table `breakfasts`:

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | primary key |
| `starts_at` | timestamptz | not null |
| `status` | text | not null, `forming` at first; one of the values of `BreakfastStatus` in `openapi.yaml` (database check) |
| `created_at` | timestamptz | not null, `now()` |

Table `memberships`:

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | primary key; the `memberId` of the API |
| `breakfast_id` | uuid | not null, refers to `breakfasts`, deleted together with it |
| `user_id` | uuid | not null, refers to `users`, deleted together with the user |
| `status` | text | not null, `joined` at first; one of the values of `MyStatus` in `openapi.yaml` (database check) |
| `joined_at` | timestamptz | not null, `now()` |

- One row per user and breakfast (unique `breakfast_id`, `user_id`), and an index on `user_id`.
- The later specs add their own columns, for example the venue and the check-in fields.

## 8. Texts

| Key | Ukrainian | English |
|---|---|---|
| `errors.PROFILE_INCOMPLETE` | Спочатку заповніть профіль. | Please finish your profile first. |
| `errors.ALREADY_JOINED` | Ви вже приєдналися до сніданку. | You have already joined a breakfast. |
| `errors.WEEKLY_LIMIT_REACHED` | Приєднатися можна лише раз на тиждень. Спробуйте наступного тижня. | You can join once a week. Please try again next week. |
| `errors.NOT_A_MEMBER` | Ви не учасник цього сніданку. | You are not in this breakfast. |

## 9. Acceptance criteria
Automated with PGlite and all migrations, as in spec 01. Unless a criterion says otherwise, the clock
is Monday 4 January 2027, 12:00 in Kyiv, and the profiles are complete. "Creates" means that a new
breakfast appears with this user as its only member. States that nothing can produce yet, such as `lost_spot`, and equal
times are inserted directly into the tables.

Joining:
- AC-05-1 (test): `POST /breakfasts/join`, `GET /breakfasts/{id}` and `GET /me/breakfasts` give 401 without a session, 403 for a removed account and 503 without
  a database.
- AC-05-2 (test): The first user to join gets 201 and creates a breakfast that starts at
  `2027-01-09T09:00:00Z`, with status `forming`, `confirmDeadline` `2027-01-08T21:00:00Z`, `myStatus`
  `joined`, `venue` and `cancelReason` `null`, and one member with `isMe` true.
- AC-05-3 (test): A user without a photo gets 422 `PROFILE_INCOMPLETE`, and nothing is saved.
- AC-05-4 (test): Joining a second time gives 409 `ALREADY_JOINED` and changes nothing. The answer is the
  same for a user who is `confirmed`, and until 11:29:59 on the day of the breakfast.
- AC-05-5 (test): Weekly limit, for a user who is `left` in a breakfast on Saturday 9 January: joining
  on Tuesday 5 January and on Sunday 10 January 23:59 gives 409 with `nextAvailableWeek` `2027-01-16`;
  on Monday 11 January 00:00 it gives 201. The same with `lost_spot`.
- AC-05-6 (test): An arrived user who joins again on Saturday 9 January at 11:30 gets `WEEKLY_LIMIT_REACHED`. If the breakfast
  was cancelled, the answer is 201.
- AC-05-7 (test): A user who joined on Friday 8 January 12:00 for Saturday 16 January and left gets
  409 with `2027-01-23` on Friday 8 January 13:00 and on Wednesday 13 January, and 201 on Monday 18 January.

Choosing:
- AC-05-8 (test): With one man in a Saturday breakfast and two in a Sunday breakfast, a woman joins the Saturday one.
- AC-05-9 (test): With two Saturday breakfasts of one and two members, the user joins the one with two. With
  equal sizes, the one with more shared interests. With equal interests, the older one. With the same
  creation time, the one with the smaller ID.
- AC-05-10 (test): A breakfast with 5 active members is not chosen. When one of the 5 is `left` or `lost_spot`, it is.
- AC-05-11 (test): With 3 women in the only breakfast, a fourth woman creates a new one at the same slot, and a
  man joins the existing one. The same with men and women exchanged.
- AC-05-12 (test): For a breakfast on Saturday 9 January, joining on Friday 8 January at 10:59:59 puts the user in it, and at
  11:00:00 creates a breakfast for Sunday 10 January.
- AC-05-13 (test): Without any breakfast, joining creates one as in this table (January 2027, Kyiv time):

  | Joined at | New breakfast on |
  |---|---|
  | Thursday 7, 11:00:00 | Saturday 9 |
  | Thursday 7, 11:00:01 | Sunday 10 |
  | Friday 8, 11:00:00 | Sunday 10 |
  | Friday 8, 11:00:01 | Saturday 16 |

- AC-05-14 (test): The same when the clocks change (2027, Kyiv time):

  | Joined at | New breakfast on |
  |---|---|
  | Friday 26 March, 10:00:00 | Sunday 28 March, `08:00Z` |
  | Friday 26 March, 10:00:01 | Saturday 3 April, `08:00Z` |
  | Friday 29 October, 12:00:00 | Sunday 31 October, `09:00Z` |
  | Friday 29 October, 12:00:01 | Saturday 6 November, `09:00Z` |

- AC-05-15 (test): The pure function does not choose a breakfast with a member it must keep apart; it chooses the next
  suitable one, or says that a new one is needed.
- AC-05-16 (test): Breakfasts with a status other than `forming` are not chosen.

Saving:
- AC-05-17 (test): 6 women and then 6 men join: the breakfasts have 5, 5 and 2 members, and never more than
  3 of one gender. With `Promise.all`, all 12 have exactly one membership, and no breakfast has more than 5
  members or more than 3 of one gender.
- AC-05-17b (test): The same user joining twice with `Promise.all` gets one 201 and one 409, and has one
  membership.
- AC-05-17c (test): Joins run one after another: the first statement in the transaction of a join takes one fixed database lock
  (`pg_advisory_xact_lock`), before anything is read. PGlite has one connection and cannot show two joins that
  really run in parallel, so this test proves the lock.
- AC-05-18 (test): `joined` is recorded once per join, with the user's and the breakfast's ID, and not for
  refused joins. If saving the event fails, the answer is still 201.
- AC-05-19 (test): If the insert into `memberships` throws, the answer is 503, both tables stay empty, and the only log line is `Breakfast request failed`.

Reading:
- AC-05-20 (test): `GET /breakfasts/{id}` shows a member all active members in the order they joined, with only the fields
  of `Member`. The answer contains no phone, email, birth date, gender or user ID of any member.
- AC-05-21 (test): It gives 404 for an unknown ID and for `abc`, and 403 `NOT_A_MEMBER` for an outsider and for
  members who are `left` or `lost_spot`.
- AC-05-22 (test): `GET /me/breakfasts`: a new user gets two empty lists. A joined breakfast is in `upcoming` until 11:29:59 and in
  `past` from 11:30:00. One that the user left, and a cancelled one, are in neither list before and in `past`
  after. `past` has the newest first, and `membersCount` leaves out who left.
- AC-05-23 (test): A member of the same breakfast gets the photo with the headers of spec 02, and 304 with
  the right `If-None-Match`. After either of the two is `left`, the answer is 404, also with
  `If-None-Match`. An outsider gets 404.
- AC-05-24 (test): Each error of section 8 has exactly the text of the table: the Ukrainian one with
  `Accept-Language: uk` and without the header, the English one with `en`.
- AC-05-24b (test): A breakfast that everybody left stays, with 0 members, and the next suitable user joins it. When an
  account is deleted from the database, its membership disappears and the spot is free.
- AC-05-25 (manual): After the merge, Neon shows the two empty tables, and `woman1@razom.test` can sign in
  on dev and sees the finished profile.

## 10. Edge cases
- EC-05-1: Everybody left a breakfast → it stays, with 0 members, and the next suitable user joins it (AC-05-24b).
- EC-05-2: A new group is full or full for one gender while the weekend is still open → a second breakfast at the
  same slot (AC-05-11).
- EC-05-3: A group could end up with men only → it can form, and the 12 h check cancels it (F-07).
- EC-05-4: A user joins on a day when only groups with 1 or 2 members are left before the 24 h check → they can still join; the
  24 h check decides (F-07).
- EC-05-5: An account is deleted by hand in the database → its memberships disappear, and the spot is free
  (AC-05-24b).
- EC-05-6: A user changes the photo or the interests after joining → the group sees the new ones. The user stays in the
  breakfast.
- EC-05-7: A user wants to change the gender after joining → not possible, it is locked after the first save
  (spec 02). If support corrects it by hand, nobody is moved.
- EC-05-8: A user turns 46 → can still join (FR-02.2).
- EC-05-9: Until F-07 and F-03 exist, nothing changes the status, so every breakfast stays `forming`, also after it is
  over. Joining and the lists go by the time, so they still work. The app is not open to the public before that.
- EC-05-10: `release` shares the database with dev, so its users and dev's test users can land in one group, until production gets
  its own database (spec 00).

- EC-05-11: A second tap after a successful join gives `ALREADY_JOINED` → the screens treat that as joined and show
  the breakfast (screens spec).
- EC-05-12: An active member's account is removed → the member still counts and is still shown until the
  F-12 spec changes that. Nothing in the app removes accounts yet.

## 11. States

| Membership | Becomes | When |
|---|---|---|
| none | `joined` | the user joins (this spec) |
| `joined` | `confirmed`, `left`, `lost_spot` | F-06 |
| `confirmed` | `left`, `arrived`, `no_show` | F-06, F-03 |

## 12. Out of scope
- All screens, also the Join button.
- Confirming and leaving (F-06), the 24 h and 12 h checks, cancelling and the offer of another breakfast
  (F-07), venues (F-08), emails (F-09), reports (F-11).
- Pauses: nothing can pause a user yet. The spec of F-04 adds the check `USER_PAUSED` between checks 2 and 3.
- What happens to the memberships of a removed user (F-12).
- Choosing a day, a group or people.

## 13. Success metrics
- At least 80% of joins lead to a held breakfast (the paid-launch threshold in FR-16.2), measured with `joined` and `held` after
  the first 4 weekends.
- Guardrail: no breakfast with more than 5 members or more than 3 of one gender when it is created or joined.

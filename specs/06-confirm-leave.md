# 06 — Confirming and leaving

**Status:** ready (v1)
**Depends on:** _core.md, 03-check-in-code.md, 05-join.md, 05-join-screens.md, 13-event-log.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.7.0 (`confirmBreakfast`, `leaveBreakfast`)
**FRS item:** F-06 (FR-06.1, FR-06.3, FR-06.4, FR-06.5)
**Jira:** RAZ-7
**Picture:** [specs/assets/06-confirm-leave.png](assets/06-confirm-leave.png). If the picture and the text differ, the text wins.

07-checks.md, section 9, changes what happens from `confirmDeadline` on.

## 1. Goal
A member can say "I'm coming", and a member whose plans change can leave before the others are sitting at the table
without them. This spec has the server part and the screens.

## 2. User stories
- US-06-1: As a member, I want to confirm with one tap, so that the group knows it can count on me.
- US-06-2: As a member whose plans changed, I want to leave and know beforehand what it costs me.
- US-06-3: As a member, I don't want to be named or asked for a reason when I leave.

## 3. Times
All times are Europe/Kyiv, and hours are real hours, also when the clocks change (05-join.md, section 3).

| Name | When | For Saturday 11:00 |
|---|---|---|
| free until | 24 hours before the start; at exactly 24 hours it is no longer free | Friday 11:00 |
| `confirmDeadline` | 12 hours before the start; at exactly 12 hours it is too late | Friday 23:00 |
| start | the start; at exactly the start nobody can leave | Saturday 11:00 |

**Active member**, **over** and **upcoming breakfast** are as in 05-join.md. A **late leave** is a leave of a `confirmed`
member that is no longer free. Only a late leave is a no-show.

## 4. Server
### 4.1 `POST /breakfasts/{id}/confirm`
No body; anything sent is ignored. Checks, in this order:

| # | Situation | Answer |
|---|---|---|
| 1 | Not signed in, or the account is removed | 401 `UNAUTHORIZED` or 403 `ACCOUNT_REMOVED` |
| 2 | Unknown ID, or a text that is not an ID | 404 `NOT_FOUND` |
| 3 | The user is not an active member | 403 `NOT_A_MEMBER` |
| 4 | The breakfast is cancelled | 409 `BREAKFAST_CANCELLED` |
| 5 | The user's status is not `joined` | 409 `ALREADY_CONFIRMED`, also after the deadline, and also for `arrived` and `no_show` |
| 6 | `confirmDeadline` has come | 409 `CONFIRM_CLOSED` |
| 7 | All good | 200 with the `Breakfast`, now with `myStatus` `confirmed` |

The user becomes `confirmed`, and `confirmed_at` is saved. A user can confirm in a group of any size, also alone.

### 4.2 `POST /breakfasts/{id}/leave`
The body is optional: `{ "acceptNoShow": true }` says that the person has seen the warning. Anything other than exactly
`true`, also no body or a broken one, counts as "not seen"; other
fields are ignored. Checks, in this order:

| # | Situation | Answer |
|---|---|---|
| 1–4 | as in 4.1 | as in 4.1 |
| 5 | The breakfast has started | 409 `ALREADY_STARTED` |
| 6 | The user is `arrived` | 409 `CANNOT_LEAVE_AFTER_ARRIVAL` |
| 7 | It is a late leave, without `acceptNoShow` | 409 `NO_SHOW_WARNING`; nothing is saved |
| 8 | All good | 200 with `LeaveResult` |

- The user becomes `left`, and `left_at` is saved. `confirmed_at` stays. So a late leave can always be recognised later: `left`,
  with `confirmed_at`, and `left_at` 24 hours or less before the start. F-04 counts no-shows from this, and does not count them if
  the breakfast was cancelled afterwards (`_core.md`).
- `noShowRecorded` is true for a late leave. `status` is always `active` and `pausedUntil` always `null` until F-04 adds
  the pauses.
- A user who has not confirmed leaves free of charge at any time before the start.
- The spot is free at once. Whether somebody new can take it is decided by 05-join.md, section 4.3. The week stays used
  (05-join.md, section 4.2).
- A second leave gets 403 `NOT_A_MEMBER`, because the user is no longer an active member.
- Neither endpoint checks whether the profile is complete: a member could join only with a complete one.

### 4.3 Saving
- Checks 2 to 7 and the saving are one transaction that first takes the same lock as joining (05-join.md, section 4.4). So
  joining, confirming and leaving run one after another, and the time is read after the lock.
- After saving, `logEvent` is called: `confirmed` after confirming; `left` after leaving, and then also `no_show` after a late
  leave. If that fails, the answer stays the same.
- 503, the log line and `no-store` are as in 05-join.md, section 6.

### 4.4 Data
One new migration adds two columns to `memberships`: `confirmed_at` and `left_at`, both `timestamptz`, empty by default.
The app cannot make a row `left` or `confirmed` before this spec is live, so nothing is filled in. A row that somebody set by hand keeps
the two columns empty and is never a late leave.

## 5. `/<lang>/group`
Two things are new.

**The status box**, under the dark card and above `group.shared`. It has a title, a text and sometimes a button:

| My status and the time | Title | Text | Button |
|---|---|---|---|
| `joined`, before `confirmDeadline` | `group.confirmBy` with the weekday and time of `confirmDeadline` | `group.confirmWhy` | `group.confirm` |
| `joined`, from `confirmDeadline` on | `group.confirmClosed` | `group.confirmClosedText` | – |
| `confirmed`, leaving is still free | `group.confirmed` | `group.leaveFreeUntil` with the weekday and time until when it is free | – |
| `confirmed`, no longer free, before the start | `group.confirmed` | `group.leaveIsNoShow` | – |
| `confirmed` from the start on, or `arrived` | `group.confirmed` | – | – |

The title `group.confirmed` is in the color `--success` with a check mark.

**The link** `group.leave` → `/<lang>/group/leave`, at the end of the page, under the member cards and `group.alone`. It is not
shown to an `arrived` member, and to nobody from the start on.

The button sends `POST /breakfasts/{id}/confirm` with `Accept-Language` equal to the page language. While it runs, it shows
`group.confirming`, and a second tap sends nothing.

| Answer | What the person sees |
|---|---|
| 200, 409 `ALREADY_CONFIRMED`, 409 `CONFIRM_CLOSED` | `/<lang>/group` opens again, and the server shows the row that is right now |
| 404, 403 `NOT_A_MEMBER`, 409 `BREAKFAST_CANCELLED` | `/<lang>/home` opens |
| 401, 403 `ACCOUNT_REMOVED` | `/<lang>/sign-up` opens |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` above the button; the button works again |

Until the next page opens, the button keeps showing `group.confirming` and cannot be tapped. The server therefore always decides which
row is shown, also when a deadline passed while the page was open, and also for a user who is already `arrived`. When the breakfast is over (`no_show`),
`/group` sends to `/home` (05-join-screens.md, section 3). The box does not change by itself while the page is open.

## 6. `/<lang>/home`
The joined card gets one line between `home.place` and the photos: the title of the status box of section 5 for the same
status and time, without its text and button. `group.confirmed` is in `--success` here too. Nothing else changes; confirming is on the group page.

## 7. `/<lang>/group/leave`
A page of its own, so that no member is on it: no name, no photo and no number of members (FR-06.5). It has the menu with
**Group** marked, no language switch, and the tab title `leave.tabTitle`.

The server decides for each request, after the first two rows and the last row of the table in 05-join-screens.md, section 3:

| Situation | What happens |
|---|---|
| no upcoming breakfast | sends to `/<lang>/home` |
| the breakfast has started, or the user is `arrived` | sends to `/<lang>/group` |
| otherwise | the page |

From top to bottom:
1. The title (`h1`) `leave.title`, and the day and time (05-join-screens.md, section 7).
2. A box: `leave.free`, or for a late leave the warning `leave.noShow` in the color `--danger`.
3. `leave.week` with the Monday from which the user can join again, and `leave.quiet`.
4. The button `leave.confirm` and under it the link `leave.stay` → `/<lang>/group`.

The date in `leave.week` comes from the same code as the weekly limit and is written like the one in `home.joinAgain`
(05-join-screens.md, section 5.1).

The button sends `POST /breakfasts/{id}/leave` with `Accept-Language`, and with `{ "acceptNoShow": true }` only if the warning
was on the page when the button was tapped, otherwise with `{}`. While it runs, it shows `leave.leaving`, and a second tap sends nothing.

| Answer | What the person sees |
|---|---|
| 200 | in place of everything above the menu: the title `leave.done`, then `leave.doneFree` or, with `noShowRecorded`, `leave.doneNoShow`, then `leave.week`, and the link `leave.toHome` → `/<lang>/home` |
| 409 `NO_SHOW_WARNING` | the warning `leave.noShow` in place of `leave.free`, with `role="alert"`; the button works again |
| 404, 403 `NOT_A_MEMBER`, 409 `BREAKFAST_CANCELLED` | `/<lang>/home` opens |
| 409 `ALREADY_STARTED`, 409 `CANNOT_LEAVE_AFTER_ARRIVAL` | `/<lang>/group` opens |
| 401, 403 `ACCOUNT_REMOVED` | `/<lang>/sign-up` opens |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` above the button; the button works again |

The date in `leave.week` after 200 is the one the page already had. After 200 the title gets the focus, and the item **Group** in the menu becomes the grey one of 05-join-screens.md, section 4.

## 8. Rules for the pages
- The rules of 05-join-screens.md, section 7, apply. All pages open with a full page load, are `no-store` and are loaded again when the browser
  brings them back from its memory.
- `{day}` in the texts is `fri`, `sat` or `sun`, the weekday in Kyiv, and `{time}` the time in Kyiv as `23:00`. Normally `confirmDeadline` is
  on Friday or Saturday at 23:00. On the two Sundays when the clocks change it is Saturday 22:00 (March) and
  Sunday 00:00 (October), and "free until" is Saturday 10:00 and Saturday 12:00.
- No new colors.
- `leave.noShow` says "less than 24 hours", also in the one second when it is exactly 24. Accepted.
- `group.confirmWhy` and `group.confirmClosedText` promise what F-07 will do. Accepted, because the app is not open to the public before that.

## 9. Texts
| Key | Ukrainian | English |
|---|---|---|
| `group.confirmBy` | `Підтвердіть до {day, select, fri {пʼятниці} sat {суботи} other {неділі}}, {time}` (ICU select) | `Confirm by {day, select, fri {Friday} sat {Saturday} other {Sunday}}, {time}` (ICU select) |
| `group.confirmWhy` | Без підтвердження місце звільниться за 12 годин до сніданку. | Unconfirmed spots are released 12 hours before the breakfast. |
| `group.confirm` | Підтверджую, що прийду | Confirm I'm coming |
| `group.confirming` | Підтверджуємо… | Confirming… |
| `group.confirmClosed` | Час на підтвердження минув | The time to confirm has passed |
| `group.confirmClosedText` | Місця без підтвердження звільняються за 12 годин до сніданку. | Unconfirmed spots are released 12 hours before the breakfast. |
| `group.confirmed` | Ви підтвердили участь | You confirmed |
| `group.leaveFreeUntil` | `Плани змінилися? Вийдіть до {day, select, fri {пʼятниці} sat {суботи} other {неділі}}, {time}. Пізніше це вважатиметься неявкою.` (ICU select) | `Plans changed? Leave before {day, select, fri {Friday} sat {Saturday} other {Sunday}}, {time}. After that it counts as a no-show.` (ICU select) |
| `group.leaveIsNoShow` | Якщо ви вийдете зараз, це вважатиметься неявкою. | If you leave now, it counts as a no-show. |
| `group.leave` | Вийти з групи | Leave the group |
| `leave.tabTitle` | Вийти з групи | Leave the group |
| `leave.title` | Вийти з групи? | Leave the group? |
| `leave.free` | Це не вважатиметься неявкою. | This won't count as a no-show. |
| `leave.noShow` | Це вважатиметься неявкою: ви підтвердили участь, а до сніданку менше ніж 24 години. | This will count as a no-show: you confirmed, and the breakfast is less than 24 hours away. |
| `leave.week` | Приєднатися до іншого сніданку можна буде з {date}. | You can join another breakfast from {date}. |
| `leave.quiet` | Ми не питаємо причину й не надсилаємо групі повідомлення. | We don't ask why, and we don't send the group a message. |
| `leave.confirm` | Вийти з групи | Leave the group |
| `leave.leaving` | Виходимо… | Leaving… |
| `leave.stay` | Залишитися | Stay |
| `leave.done` | Ви вийшли з групи | You've left the group |
| `leave.doneFree` | Це не вважається неявкою. | It doesn't count as a no-show. |
| `leave.doneNoShow` | Це записано як неявку. | It was recorded as a no-show. |
| `leave.toHome` | На головну | Back to home |
| `errors.BREAKFAST_CANCELLED` | Цей сніданок скасовано. | This breakfast was cancelled. |
| `errors.ALREADY_CONFIRMED` | Ви вже підтвердили участь. | You have already confirmed. |
| `errors.CONFIRM_CLOSED` | Час на підтвердження минув. | The time to confirm has passed. |
| `errors.ALREADY_STARTED` | Сніданок уже почався. | The breakfast has already started. |
| `errors.CANNOT_LEAVE_AFTER_ARRIVAL` | Ви вже на сніданку, тому вийти не можна. | You have already arrived, so you can't leave. |
| `errors.NO_SHOW_WARNING` | Це вважатиметься неявкою. | This will count as a no-show. |

## 10. Acceptance criteria
As in 05-join.md: PGlite with all migrations, complete profiles, and the clock on Monday 4 January 2027, 12:00 in Kyiv unless
said otherwise. The breakfast is on Saturday 9 January. States that nothing can produce yet are inserted into the tables.

Server:
- AC-06-1 (test): Both endpoints give 401 without a session, 403 `ACCOUNT_REMOVED` for a removed account, 503 without a database, 404 for an
  unknown ID and for `abc`, 403 `NOT_A_MEMBER` for an outsider and for a member who is `left` or `lost_spot`, and 409
  `BREAKFAST_CANCELLED` for a cancelled breakfast. Nothing is saved.
- AC-06-2 (test): A `joined` user who confirms gets 200 with `myStatus` `confirmed`; `confirmed_at` is the time of the clock.
- AC-06-3 (test): Confirming on Friday 22:59:59 gives 200, at 23:00:00 `CONFIRM_CLOSED`. A `confirmed` user gets `ALREADY_CONFIRMED` before and
  after the deadline. The same user confirming twice with `Promise.all` gets one 200 and one 409.
- AC-06-4 (test): For Sunday 28 March 2027 the last second to confirm is Saturday 21:59:59, and for Sunday 31 October 2027 it is
  Saturday 23:59:59.
- AC-06-5 (test): Leaving gives 200 with `noShowRecorded`, `status` `active` and `pausedUntil` `null`, and saves `left` and
  `left_at`:

  | My status | Time | `acceptNoShow` | Answer |
  |---|---|---|---|
  | `joined` | Monday; Friday 11:00:00; Friday 23:30 | no | 200, `noShowRecorded` false |
  | `confirmed` | Friday 10:59:59 | no | 200, `noShowRecorded` false |
  | `confirmed` | Friday 11:00:00 | no | 409 `NO_SHOW_WARNING`, nothing saved |
  | `confirmed` | Friday 11:00:00; Saturday 10:59:59 | `true` | 200, `noShowRecorded` true, `confirmed_at` kept |
  | `confirmed` or `joined` | Saturday 11:00:00 | `true` | 409 `ALREADY_STARTED` |
  | `arrived` | Saturday 10:55 | `true` | 409 `CANNOT_LEAVE_AFTER_ARRIVAL` |

  For a breakfast on Sunday 10 January, leaving as `confirmed` is free on Saturday at 10:59:59 and gets the warning at 11:00:00.

- AC-06-6 (test): No body, a broken body, `{"acceptNoShow": "true"}` and `{"acceptNoShow": 1}` count as "not seen". `acceptNoShow` `true` on a free leave
  records no no-show.
- AC-06-7 (test): After a leave the user is not in `members` any more, the user gets 403 for the breakfast and 404 for the photos of the others, and
  a new user can take the spot in a group that was full. A second leave gives 403 `NOT_A_MEMBER`, also with `Promise.all`: one 200, one 403.
- AC-06-8 (test): Joining again after a leave gives `WEEKLY_LIMIT_REACHED` with `2027-01-16`.
- AC-06-9 (test): Events: `confirmed` once per confirmation; `left` once per leave; `no_show` after `left` for a late leave
  only; none for refused requests. If saving an event fails, the answer is still 200.
- AC-06-10 (test): In both endpoints the first statement of the transaction takes the lock of joining. If the update throws, the answer is 503,
  nothing is saved, and the only log line is `Breakfast request failed`.
- AC-06-11 (test): Each new error has the text of section 9 in both languages.

Pages (each in `uk` and `en`):
- AC-06-12 (test): `/group` shows each row of the first table in section 5, with the right title, text and button, and the leave link only where
  section 5 says so. The titles for Saturday 9 January are "Підтвердіть до пʼятниці, 23:00" and "Confirm by Friday, 23:00"; for Sunday 10 January `суботи, 23:00`, for 28 March `суботи, 22:00` and
  for 31 October `неділі, 00:00`, also with the time zone `America/New_York`.
- AC-06-13 (test): The confirm button, tapped twice, sends one `POST` with the language of the page and shows
  `group.confirming`.
- AC-06-14 (test, one case per row): The answers of the second table in section 5 show what it says; with no answer there is no error after 19.999 seconds
  and there is one after 20.
- AC-06-15 (test): `/home` shows the line of section 6 for each row of the first table in section 5.
- AC-06-16 (test): `/group/leave`: signed out, unfinished profile, no database, no upcoming breakfast, started and `arrived` go where section 7
  says. The tab title is right in each case that shows a page.
- AC-06-17 (test): The leave page shows `leave.free` for `joined` at any time and for `confirmed` on Friday 10:59:59, and `leave.noShow` for `confirmed`
  on Friday 11:00:00. `leave.week` has `11 січня` and `11 January`.
- AC-06-18 (test): In a group of 5, what the server sends for `/group/leave` contains no name, photo address, member ID or number of members of the group.
- AC-06-19 (test): The leave button, tapped twice, sends one `POST`, with `{}` while `leave.free` is shown and with `{"acceptNoShow":true}` while the
  warning is shown.
- AC-06-20 (test, one case per row): The answers of the table in section 7 show what it says. After `NO_SHOW_WARNING` the next tap sends
  `{"acceptNoShow":true}`. With no answer there is no error after 19.999 seconds and there is one after 20.
- AC-06-21 (test): On `/group/leave`, `pageshow` with `persisted` true reloads once, with false not at all; **Group** has `aria-current="page"` in the menu.
- AC-06-22 (manual, by the developer): With `next build` and `next start`, `GET /uk/group/leave` with the cookie of a member answers with a
  `Cache-Control` header that contains `no-store`.
- AC-06-23 (manual, by the developer, measured in a browser): At 360 and 390 px, in both languages, on `/home`, `/group`, `/group/leave` and after leaving: the
  elements are in the order of this spec; the color of `group.confirmed` is `--success` and of `leave.noShow` `--danger`; the page is not wider than the
  screen; scrolled to the end, the last element ends above the menu; every link, button and menu item is at least 44 px high.
- AC-06-24 (manual, by Valerii on dev): Two test users A and B are in the same group. A confirms and sees `group.confirmed` on `/home` and `/group`.
  B leaves, sees the date from which B can join again, and has the grey button on `/home`. When A loads `/group` again, B is not in it.

## 11. Edge cases
- EC-06-1: The leave page is opened on Friday 10:59 and the button tapped at 11:01 → `NO_SHOW_WARNING`: the warning appears, and only a second tap
  leaves (AC-06-20).
- EC-06-2: No answer in 20 seconds, but the server saved it → the next tap gives `ALREADY_CONFIRMED`, shown as confirmed (AC-06-14), or
  `NOT_A_MEMBER`, which opens `/home` with the grey button and the date (AC-06-20).
- EC-06-3: Confirmed or left in another tab → the same as EC-06-2.
- EC-06-4: The page stays open past a deadline → the server decides, and the tables say what appears (AC-06-14, AC-06-20). Confirming on Friday 11:05 on a
  page from 10:59 therefore shows `group.leaveIsNoShow`, not the free time that has passed (AC-06-12).
- EC-06-5: The last member leaves → the breakfast stays with 0 members (EC-05-1).
- EC-06-6: Members leave after the 12 h check and fewer than 3 confirmed ones are left → the breakfast is not cancelled (FR-07.5, 03-check-in-code.md). No test.
- EC-06-7: A member leaves late, and the breakfast is cancelled at the 12 h check → the person was told "no-show", but F-04 does not count it. No test here.
- EC-06-8: The code holder leaves → 03-check-in-code.md chooses another one; there is no code yet. No test.
- EC-06-9: A user confirms and wants to take it back without leaving → not possible; leaving is the way. No test.
- EC-06-10: A member did not confirm in time → until F-07 is built, the member stays in the group and sees `group.confirmClosed`. F-07 takes the spot away at the 12 h check.
- EC-06-11: Without JavaScript the buttons do nothing. Accepted, as for **Join**. No test.

## 12. States
| Membership | Becomes | When | The person sees |
|---|---|---|---|
| `joined` | `confirmed` | confirms before `confirmDeadline` | `group.confirmed` |
| `joined` | `left` | leaves before the start | `leave.done`, then the grey Join button |
| `confirmed` | `left` | leaves before the start; a late leave is a no-show | the same, with `leave.doneNoShow` |

## 13. Out of scope
- The 24 h and 12 h checks, taking away unconfirmed spots (FR-06.2) and what people see after a cancellation: F-07, the next spec. Those checks must take the
  same lock as 4.3.
- Pauses and warnings after a no-show, and counting them (F-04). Until then the pages say "no-show" without a consequence.
- The safety button, reports and the question why somebody leaves (F-11). The prototype has them in one panel with leaving.
  Valerii decided on 28 December 2026 to leave the question out for now.
- A reminder to confirm (F-09), showing who has confirmed, and the café (F-08).

## 14. Success metrics
- At least 80% of members in breakfasts that reach the 12 h check have confirmed, measured with `joined` and `confirmed` after the first 4 weekends.
- Guardrail: fewer than 5% of confirmed members leave late.

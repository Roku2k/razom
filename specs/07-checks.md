# 07 — The 24-hour and 12-hour checks

**Status:** draft
**Depends on:** _core.md, 03-check-in-code.md, 05-join.md, 05-join-screens.md, 06-confirm-leave.md, 13-event-log.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.8.0
**FRS item:** F-07 (FR-07.1 to FR-07.5), FR-06.2
**Jira:** RAZ-7
**Picture:** [specs/assets/07-checks.png](assets/07-checks.png). If the picture and the text differ, the text wins.

## 1. Goal
A breakfast that would be too small is cancelled in time, a spot that nobody confirmed is released, and everybody
concerned sees on `/home` what happened and what they can do now.

## 2. User stories
- US-07-1: As a member, I want to know in time that the breakfast is cancelled, and why, so that I don't go there.
- US-07-2: As a member of a cancelled breakfast, I want to join the next one with one tap.
- US-07-3: As a member who confirmed, I want to see that the breakfast is on.
- US-07-4: As a member who forgot to confirm, I want to see why I am not in the group any more.

## 3. The two checks
Hours are real hours, also when the clocks change (05-join.md, section 3). **Active member** and **over** are as in 05-join.md.

| Check | Due | For Saturday 11:00 | Looks at breakfasts with the status |
|---|---|---|---|
| 24 h check | from exactly 24 hours before the start on | Friday 11:00 | `forming` |
| 12 h check | from exactly 12 hours before the start on | Friday 23:00 | `scheduled` |

**24 h check**
- Fewer than 3 members who are `joined` or `confirmed` → status `cancelled`, `cancel_reason` `NOT_ENOUGH_JOINED`.
- Otherwise → status `scheduled`.

**12 h check**, the first row that fits:

| # | Situation | Result |
|---|---|---|
| 1 | fewer than 3 `confirmed` members | `cancelled`, `NOT_ENOUGH_CONFIRMED` |
| 2 | no `confirmed` member has the gender `female` (every member has a gender, because joining needs a finished profile) | `cancelled`, `NO_WOMEN` |
| 3 | otherwise | status `confirmed`; every member who is still `joined` becomes `lost_spot` |

- When a breakfast is cancelled, the statuses of its members stay as they are. Nobody loses a spot, and nothing counts as a no-show or
  against the weekly limit (05-join.md, section 4.2).
- `lost_spot` is not a no-show. The week stays used, as after leaving.
- If confirmed members leave after the 12 h check, the breakfast stays `confirmed`, also with fewer than 3 (FR-07.5). `/group` still shows `group.on`, and `group.count` with the members who are left:
  check-in decides whether the breakfast was held.
- **The check-in code:** this spec does not make one, because check-in has no tables, API or screens yet. The server spec of F-03 adds that step to
  row 3 of the 12 h check, in the same transaction, by calling `createCheckIn` (03-check-in-code.md, section 3.2). Until then no breakfast has a code.
- Removed accounts (`removedAt`) are counted like all others. Nothing removes a member's account before a breakfast yet; F-12 decides what happens then.

## 4. When the checks run
There is no timer. The checks that are due run **before anything reads or changes a breakfast**: in `POST /breakfasts/join`,
`POST /breakfasts/{id}/confirm`, `POST /breakfasts/{id}/leave`, `GET /breakfasts/{id}`, `GET /me/breakfasts`, and in the code with which
`/home`, `/group`, `/group/leave` and `/account` read the breakfast.

The result is the same as with a timer that rings on the second. Between the time a check is due and the time it runs nobody can join, confirm or
leave, because each of these runs the check first. So the check always sees the members of the moment when it was due.
A `confirmed` member who leaves at exactly 24 hours before the start therefore leaves after the check: that is a late leave with its warning (06-confirm-leave.md, section 4.2).

1. Without the lock: is any check due? If not, nothing else happens. This is one query.
2. If one is due: a transaction takes the lock of joining as its first statement (06-confirm-leave.md, section 4.3), reads the time after that, and
   runs every due check of **every** breakfast, first the 24 h check, then the 12 h check. A breakfast for which both are due goes
   through both, so `forming` can become `confirmed` or `cancelled` in one run.
3. In the three `POST` endpoints the checks run in the transaction of the endpoint, after its lock and with its time. They stay saved
   when the endpoint then answers with an error.
4. If a check cannot be saved, nothing of that run is saved, and the request answers as if the database could not be read: 503, or the 503 page.
   The log line is `Breakfast request failed`. The next request tries again.

**Events** (13-event-log.md), after the transaction, only by the request that made the change: `cancelled` once per cancelled breakfast, and
`removed_unconfirmed` for each member who became `lost_spot`. Their time is the time the check ran. A failing event does not change the answer.

`GET /photos/{id}` does not run the checks. A page or an API request that shows the address of a photo has run them already.

F-09 will send emails at these moments and therefore needs a timer. It then calls the same code; nothing here changes.

## 5. The database
Table `breakfasts` gets `cancel_reason`: text, null allowed, one of `NOT_ENOUGH_JOINED`, `NOT_ENOUGH_CONFIRMED`, `NO_WOMEN`. One migration made by
`npx drizzle-kit generate`. Old rows keep null. Breakfasts from before this spec go through the checks in the
first run like all others, also those that are over. They get their status and their events late, with the time of the run; the app has only test data then.

## 6. The API
- `Breakfast.cancelReason` is `cancel_reason` instead of always null.
- `status` can now be `scheduled`, `confirmed` and `cancelled`.
- `POST /breakfasts/{id}/confirm` by a `lost_spot` member answers 409 `CONFIRM_CLOSED` instead of 403 `NOT_A_MEMBER`: the reason they
  can't confirm is the time. The button already opens `/group` then, and the server sends on to `/home`.
- Everything else stays: `lost_spot` members get 403 `NOT_A_MEMBER` for `GET /breakfasts/{id}` and for leaving, and a cancelled breakfast
  answers 409 `BREAKFAST_CANCELLED` to confirming and leaving.

## 7. `/<lang>/home`
A cancelled breakfast is not upcoming, and neither is one where the user is `lost_spot`. So `/group` and `/group/leave` send to `/home`, and **Group** in the menu is grey.

Without an upcoming breakfast, a **notice** can stand between the greeting and the Join card.

**Which breakfast it is about:** only the one that the user joined last (`joined_at`). The notice is shown if that breakfast is not over, and either
it is `cancelled` and the user is an active member of it, or the user is `lost_spot` in it. It needs no
button to close: it disappears for good when the user joins another breakfast, also if they leave that one again, and at the latest 30 minutes after the time at which the breakfast would have started.

| Situation | Title (`h2`) | Text |
|---|---|---|
| `NOT_ENOUGH_JOINED` | `home.cancelled` | `home.cancelledJoined` |
| `NOT_ENOUGH_CONFIRMED` | `home.cancelled` | `home.cancelledConfirmed` |
| `NO_WOMEN` | `home.cancelled` | `home.cancelledMix` |
| cancelled without a reason | `home.cancelled` | – |
| `lost_spot` | `home.lostSpot` | `home.lostSpotText` with the weekday and time of `confirmDeadline` (06-confirm-leave.md, section 8) |

- Under the title stand the day and time of that breakfast (05-join-screens.md, section 7), then the text. For a cancelled breakfast `home.cancelledFree` follows.
- The notice has the background `--sun-soft` and the border `--sun`, like the status box on `/group`.

**The Join card under it.** After `lost_spot` it is the grey one with the date, as after leaving. After a cancellation the user can join at once:
- If there is a breakfast that this user would join now (05-join.md, section 4.3, without making a new one), the card shows **the offer**:
  the title `home.offer`, the day and time of that breakfast, `group.count` with its active members, and the button `home.join`.
- Otherwise it is the usual Join card. Tapping its button may start a new breakfast.

The offer needs no new request: the button sends the usual `POST /breakfasts/join`. No name, photo or ID of the offered group goes to the browser.
The offer is only shown together with the notice of a cancellation. A person with an unfinished profile never sees `/home` (05-join-screens.md, section 3). Pauses come
with F-04, which also decides what a paused person sees here.

## 8. `/<lang>/group` and the joined card
The badge on the dark card, the line under the photos and the dashed circles for free spots now follow the status:

| Status | Badge | Line | Dashed circles |
|---|---|---|---|
| `forming` | `group.looking` or `group.forming`, as before | as before | as before |
| `scheduled` | `group.waiting` | `group.count` | none |
| `confirmed` | `group.on` | `group.count` | none |

- From the 24 h check on nobody can join, so nothing says that people are missing or that we are looking for them. The joined card on `/home` has no dashed circles then either.
- `group.alone` is only shown while the breakfast is `forming`.
- After the 12 h check only confirmed members are left in the group, so everybody sees who is coming.
- The other members don't get a message about who lost a spot; they only see the smaller group.

## 9. What changes in earlier specs
| Where | Before | Now |
|---|---|---|
| 05-join-screens.md, section 6 | badge, line and circles depend only on the number of members | section 8 |
| 05-join-screens.md, EC-05-27 | no explanation after a cancellation | the notice, section 7 |
| 06-confirm-leave.md, section 5 and 6, row "`joined`, from `confirmDeadline` on" | `group.confirmClosed` | cannot happen any more: this member is `lost_spot`, or the breakfast is cancelled. The row, `group.confirmClosed` and `group.confirmClosedText` are removed |
| 06-confirm-leave.md, 4.1 | `joined` after the deadline → `CONFIRM_CLOSED` | the same answer, because the member is `lost_spot` (section 6), or `BREAKFAST_CANCELLED` |
| 06-confirm-leave.md, 4.2 | `joined` can leave after the deadline | 403 `NOT_A_MEMBER`, or 409 `BREAKFAST_CANCELLED`; the page opens `/home` with the notice |
| 06-confirm-leave.md, EC-06-10 | the member stays in the group | the member loses the spot |

The tests of these specs that look at a time from 24 hours before the start on need a breakfast that passes the checks: at least 3 members, one of
them a woman, and enough of them confirmed. Tests for a removed row are changed to the new result, and the PR lists them.

## 10. Texts
| Key | Ukrainian | English |
|---|---|---|
| `home.cancelled` | Сніданок скасовано | The breakfast is cancelled |
| `home.cancelledJoined` | Приєдналося менше ніж 3 людини, а цього замало для сніданку. | Fewer than 3 people joined, and that's not enough for a breakfast. |
| `home.cancelledConfirmed` | Участь підтвердили менше ніж 3 людини, а цього замало для сніданку. | Fewer than 3 people confirmed, and that's not enough for a breakfast. |
| `home.cancelledMix` | Цього разу не вдалося зібрати змішану групу. | We couldn't put together a mixed group this time. |
| `home.cancelledFree` | Це не впливає на вашу відвідуваність. | This doesn't affect your attendance record. |
| `home.lostSpot` | Ваше місце звільнилося | Your spot was released |
| `home.lostSpotText` | Ви не підтвердили участь до {day, select, fri {пʼятниці} sat {суботи} other {неділі}}, {time}. Це не вважається неявкою. | You didn't confirm by {day, select, fri {Friday} sat {Saturday} other {Sunday}}, {time}. This doesn't count as a no-show. |
| `home.offer` | Найближчий сніданок з вільним місцем | The next breakfast with a free spot |
| `group.waiting` | Чекаємо підтверджень | Waiting for confirmations |
| `group.on` | Сніданок відбудеться | The breakfast is on |

- The prototype also says that nothing is charged. Razom takes no payment, so that sentence is left out.
- `home.cancelledMix` does not say that women were missing.

## 11. Acceptance criteria
Times are in Kyiv; the breakfast is on Saturday 9 January 2027, 11:00, unless something else is said.

**The checks**
- AC-07-1 (test): With 2 active members, a request on Friday 10:59:59 changes nothing; at 11:00:00 the breakfast is `cancelled` with `NOT_ENOUGH_JOINED`.
- AC-07-2 (test): With 3 active members (`joined` or `confirmed`) it is `scheduled` at 11:00:00. Members who are `left` don't count.
- AC-07-3 (test): On Friday 22:59:59 the 12 h check changes nothing. At 23:00:00, one case per row:

  | Members | Result |
  |---|---|
  | 2 `confirmed` and 3 `joined` | `cancelled`, `NOT_ENOUGH_CONFIRMED`, the 3 stay `joined` |
  | 2 men `confirmed`, 1 woman `joined` | `cancelled`, `NOT_ENOUGH_CONFIRMED` |
  | 3 men `confirmed`, 2 women `joined` | `cancelled`, `NO_WOMEN`, the 2 stay `joined` |
  | 3 women `confirmed` | `confirmed` |
  | 2 men and 1 woman `confirmed`, 2 `joined` | `confirmed`, the 2 become `lost_spot` |

- AC-07-4 (test): After the 12 h check, 2 of 3 confirmed members leave: the breakfast stays `confirmed`.
- AC-07-5 (test): For Sunday 28 March 2027 the checks are due on Saturday 10:00 and 22:00; for Sunday 31 October on Saturday 12:00 and Sunday 00:00. Each is
  tested one second before and at the time.
- AC-07-6 (test): No request between Friday 10:59 and Saturday 00:00:00, then one `GET /me/breakfasts` runs both checks: with 3 confirmed, one of them a woman, the breakfast is `confirmed`, with 3 joined and none confirmed
  `cancelled` with `NOT_ENOUGH_CONFIRMED`, with 2 joined `cancelled` with `NOT_ENOUGH_JOINED`.
- AC-07-7 (test): One request runs the due checks of all breakfasts, also of those where the user is not a member.

**When they run**
- AC-07-8 (test, one case for each of the five endpoints and one for the code that all four pages of section 4 use): called at 11:00:00 with a breakfast of 2, it is cancelled afterwards.
- AC-07-9 (test): With 3 members, one who is `joined` leaves at 11:00:00: the check counts 3 first, so the breakfast is `scheduled` and the leave succeeds without a no-show. A `confirmed` one
  gets `NO_SHOW_WARNING`, and with `acceptNoShow` leaves with a no-show. With 2 members the same leave
  answers `BREAKFAST_CANCELLED`, nobody becomes `left`, and the cancellation is saved.
- AC-07-10 (test): With a log of all queries: with nothing due, a `GET` opens no transaction and has one query for the checks. With something due, the first query in the transaction
  is the one that takes the lock.
- AC-07-11 (test): Two requests at the same time (`Promise.all`) save each event once: `cancelled` once per breakfast with the breakfast ID and no user ID,
  `removed_unconfirmed` once per member who lost the spot. A cancelled breakfast gives no `removed_unconfirmed`. A failing event does not change the answer.
- AC-07-12 (test): If the 12 h check cannot be saved (a trigger in the test database makes the update of `breakfasts` fail), the request answers 503 with one log line, nothing of the run is saved, and the next request after the repair succeeds.

**The API**
- AC-07-13 (test): `GET /breakfasts/{id}` gives an active member of a cancelled breakfast the `cancelReason`; `GET /me/breakfasts` does not have it in `upcoming`.
- AC-07-14 (test): A `lost_spot` member gets 409 `CONFIRM_CLOSED` for confirming and 403 `NOT_A_MEMBER` for `GET` and for leaving, and 404 for the photos of the others.
- AC-07-15 (test): After a cancellation on Friday 11:00 a member joins again at once: with an open breakfast on Sunday 10 January they get that one, without one a new breakfast is made. A `lost_spot` member gets `WEEKLY_LIMIT_REACHED`.

**The pages**, in both languages
- AC-07-16 (test): `/home` shows the notice of section 7 for each row of its table, with the right day, time and text, and `home.cancelledFree` only for a cancellation.
- AC-07-17 (test): `/group` and `/group/leave` send a member of a cancelled breakfast and a `lost_spot` member to `/home`. No notice: with an upcoming breakfast, for a user who left, and from Saturday 11:30:00 on (it is there at 11:29:59). Somebody who joined breakfast B after breakfast A was cancelled sees a notice only about B: none while B is upcoming,
  none after leaving B, and one about B when B is cancelled too.
- AC-07-18 (test): After a cancellation with a suitable breakfast on Sunday, the card shows the offer with its day, time and number of members, and the button joins it.
  Without a suitable one (none, full, or no room for the user's gender) the usual card is shown. After `lost_spot` the button is grey with the date and there is no offer.
- AC-07-19 (test): The offered breakfast has two members with known names. The HTML and the data that the server sends to the browser for `/home` contain neither their names, user IDs, membership IDs and photo IDs, nor the ID of the breakfast.
- AC-07-20 (test): `/group` shows badge, line and circles of section 8 for each status, also for a `scheduled` and a `confirmed` breakfast with 2 members left, and `group.alone` only while
  `forming`. The joined card on `/home` has dashed circles only while `forming`.
- AC-07-21 (test): Both languages have the texts of section 10, and `group.confirmClosed` and `group.confirmClosedText` are gone.
- AC-07-22 (manual, by the developer, measured in a browser): At 360 and 390 px, in both languages, on `/home` with each notice and on `/group` with each badge: `/home` has the order greeting, title, day and
  time, text, `home.cancelledFree`, Join card or offer; the page is not wider than the screen,
  scrolled to the end the last element ends above the menu, and every link, button and menu item is at least 44 px high.
- AC-07-23 (manual, by Valerii on dev): Two test users join the same breakfast. After its 24 h check both see on `/home` that it is cancelled and why, and can join again.
  They join on Wednesday or earlier; the checks of a Saturday breakfast are due on Friday at 11:00 and 23:00.

## 12. Edge cases
- EC-07-1: Nobody opens the app when a check is due → it runs with the next request, with the same result (AC-07-6). If that is after the start, the breakfast still gets its status.
- EC-07-2: A page stays open when a check becomes due → it does not change by itself. The next tap or load shows the new state (AC-07-9).
- EC-07-3: A member taps **Confirm** at 23:00:00 → `CONFIRM_CLOSED`, then `/home` with `home.lostSpot`, or with the cancellation (AC-07-14, AC-07-16).
- EC-07-4: A member left late and the breakfast is then cancelled at the 12 h check → the person has no notice, and can join again. F-04 must not count this no-show (EC-06-7). No test here.
- EC-07-5: Everybody left before the 24 h check → cancelled with `NOT_ENOUGH_JOINED` and one event (AC-07-1 with 0 members).
- EC-07-6: The offered breakfast fills up before the tap → joining finds another breakfast, perhaps on another day, or starts a new one. `/group` shows its day, and leaving is free. No test: this is
  how joining always works.
- EC-07-7: The Sunday breakfast that somebody joined after a cancellation is cancelled too → the notice is about Sunday, the one joined last (AC-07-17).
- EC-07-8: A cancellation on Friday 23:00 for Saturday → Sunday can still be offered, because joining Sunday closes on Saturday 11:00 (AC-07-15).
- EC-07-9: No café is chosen → until F-08 the pages say `home.place`, also when the breakfast is on. The app is not open to the public before F-08. No test.

## 13. Out of scope
- The café and `venue_revealed` (F-08), emails and the timer they need (F-09), the check-in code and its holder (F-03, see section 3), counting no-shows (F-04).
- `in_progress`, `held` and `not_held`: F-03. Until then a breakfast that took place stays `confirmed`.
- Moving people from a cancelled breakfast to another one without a tap.

## 14. Success metrics
- At least 40% of members of a cancelled breakfast join another one within 7 days, measured with `cancelled` and `joined` after the first 4 weekends.
- Guardrail: fewer than 20% of breakfasts with at least 1 member are cancelled.

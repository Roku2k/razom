# 05 — Joining screens

**Status:** ready (v1)
**Depends on:** _core.md, 05-join.md, 01-sign-in-screens.md, 02-profile-screens.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.6.0 (`joinBreakfast`); no change
**Picture:** /specs/assets/05-join-screens.png (approved by Valerii; based on the Razom Prototype)
**FRS item:** F-05 (FR-05.1, FR-05.8, FR-05.9), FR-02.5
**Jira:** RAZ-6

IDs continue after those of 05-join.md with a gap on purpose: criteria from AC-05-30, edge cases from
EC-05-20. Where the picture and this text differ, the text wins.

## 1. Goal
A user with a finished profile taps one button, is in a group, and sees who else is in it.

## 2. User stories
- US-05-4: As a user, I want one clear button to join, so that I don't have to think about dates or groups.
- US-05-5: As a member, I want to see the people in my group and how many are still needed, so that I know what
  to expect.

## 3. Pages
| Address | What |
|---|---|
| `/<lang>/home` | the page after signing in: Join, or the joined breakfast (section 5) |
| `/<lang>/group` | the group of the upcoming breakfast (section 6) |
| `/<lang>/account` | the profile, as in 02-profile-screens.md, section 8, now also with the menu (section 4) |

The server decides for each request what a page shows:

| Situation | `/home` | `/group` | `/account` |
|---|---|---|---|
| `UNAUTHORIZED` or `ACCOUNT_REMOVED` | sends to `/<lang>/sign-up` | same | same |
| profile not complete | sends to the step where something is missing (02-profile-screens.md, section 8) | same | same |
| no upcoming breakfast | the Join card; with the weekly limit reached, its button is grey (5.1) | sends to `/<lang>/home` | the profile |
| an upcoming breakfast | the joined card | the group | the profile |
| no database, or reading fails | only `errors.SERVICE_UNAVAILABLE`, without the menu | same | same |

- **Upcoming breakfast** means the first entry of `upcoming` in 05-join.md, section 5.2. The pages read
  it on the server with the same code as the API, not with a request to the API. From 30 minutes after the start
  the pages therefore no longer show the group.
- The pages get only the fields of `Breakfast` and `Member` in `openapi.yaml`.
- `Cache-Control` contains `no-store`, and a page that the browser brings back from its memory is loaded again, as in
  02-profile-screens.md, section 4.
- `/home` and `/group` have no language switch (14-languages.md, section 3.2).
- Tab titles, always the same, also in the 503 case and after joining: `/home` has `home.joinTabTitle`, `/group` has
  `group.tabTitle`, `/account` keeps its own.
- The first name in `home.hello` comes from the signed-in account. No other value of the account goes to the browser on
  `/home` and `/group`, except the saved language, which 3.1 needs on `/home`.

### 3.1 What changes in the other pages
| Where | Before | Now |
|---|---|---|
| after a correct code, `isNewUser` false | `/<lang>/account` | `/<lang>/home` |
| `/sign-up` opened by a signed-in account | `/<lang>/account` | `/<lang>/home` |
| **Done** and **Skip** in step 3 of the profile | `/<lang>/account` | `/<lang>/home`, also after editing |
| the saved language follows the page (02-profile-screens.md, section 8) | when `/account` opens | when `/home` or `/account` opens |

Back in step 1 of a finished profile still goes to `/account`. The start page `/<lang>` does not change.

## 4. The menu
At the bottom of the three pages, always visible: `nav` with the name `menu.label` and three items, each with an
icon and a text: `menu.home`, `menu.group`, `menu.profile`. They are links with a full page load.
- The item of the open page has `aria-current="page"`.
- Without an upcoming breakfast **Group** is not a link: it is grey, has `aria-disabled="true"`, and screen
  readers get `menu.groupDisabled` as its description.
- The page ends above the menu, so the menu never covers anything at the end of the page. Each item is at least 44 px high.

## 5. `/<lang>/home`
From top to bottom:
1. `home.city`, and the title (`h1`) `home.hello` with the first name.
2. The Join card or the joined card.
3. `home.howTitle` with the three sentences `home.how1` to `home.how3`, numbered.

### 5.1 Join card
Dark card with `home.joinTitle`, `home.joinText` and the yellow button `home.join`.

**Weekly limit:** if the limit of 05-join.md, section 4.2, is reached when the page opens, the button is grey, has `aria-disabled="true"`
and sends nothing when tapped, and `home.joinAgain` with the date stands under it. The server decides this with the same code as check 4 of
`POST /breakfasts/join`, so the page and the API never disagree. A new load of the page from that Monday on shows
the yellow button again.

The button sends `POST /breakfasts/join` with `Accept-Language` equal to the page language. While it runs, it shows
`home.joining`, and a second tap sends nothing.

| Answer | What the person sees |
|---|---|
| 201, or 409 `ALREADY_JOINED` | `/<lang>/group` opens with a full page load; until then the button keeps showing `home.joining` and cannot be tapped |
| 409 `WEEKLY_LIMIT_REACHED` | the grey button and `home.joinAgain`, as above (the page was opened before the limit was reached) |
| 422 `PROFILE_INCOMPLETE` | `/<lang>/home` opens again, and the server sends the person to the missing step |
| 401, 403 | `/<lang>/sign-up` opens |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` above the button; the button works again |

The date in `home.joinAgain` is the Monday of the week of `nextAvailableWeek`, five days before that Saturday, as day and long
month without a weekday and a year: for
`2027-01-16` it is `11 січня` or `11 January`.

### 5.2 Joined card
`home.joined`, the day and time (section 7), `home.place`, the photos of the members, `group.count`, and the button
`home.seeGroup` → `/<lang>/group`. The photos have an empty `alt`, because the group page has the names.
The photos follow the same rule as
the spots in section 6: at least three circles, the free ones dashed, and more only when more people join.

## 6. `/<lang>/group`
From the 24 h check on, 07-checks.md, section 8, decides about the badge, the line and the free spots.

From top to bottom:
1. The title (`h1`): `group.titleSaturday` or `group.titleSunday`.
2. A dark card:
   - `group.looking` with fewer than 3 members, `group.forming` with 3 or more;
   - the day and time, and `home.place`;
   - the spots: at least three, and one more only when a fourth and a fifth member join. Each member's photo fills one, in the
     order of the API with an empty `alt`; with fewer than 3 members the rest are dashed. They stay in
     one row, also with 5 members on a screen 360 px wide;
   - `group.count`; with fewer than 3 members also `group.needed` on its own line, with the number 3 minus the members.
3. `group.shared` with the interests that **all** members have, in the order of 02-profile.md, section 7. They are
   joined with `Intl.ListFormat` (type `conjunction`) for `uk` and `en-GB`: `Кава і Книги`, `Coffee and Books`. Not
   shown with one member or without such an interest.
4. `group.members`, and one card for each member, in the order of the API:
   - the photo, with the first name as `alt`, also on the user's own card;
   - `Олена, 33`; for the user's own card `group.you` in place of name and age;
   - the job line, if there is one;
   - the interests in their saved order;
   - each icebreaker question with its answer.
5. With one member: `group.alone` under the card.

No text says that the breakfast will surely take place: the 24 h and 12 h checks of `_core.md` can still cancel a
group of 3 or more. The people see each other straight after joining (FR-05.8). The page does not refresh by itself.

## 7. Rules for both pages
- **Day and time:** always in Europe/Kyiv, whatever the phone says. `Intl.DateTimeFormat` for `uk` and `en-GB`
  gives weekday, day and long month in one text, with a capital first letter. After it come `, ` and the time, `11:00`:
  `Субота, 9 січня, 11:00` and `Saturday 9 January, 11:00`.
- Names, job lines and answers are shown as text, never as HTML, and long words wrap.
- No name, photo address or other personal data in the page address or in `console`.
- Errors have `role="alert"`. `home.joinAgain` is not an error: it is linked to the button with `aria-describedby`, and when
  it appears after a 409 answer, it has `role="status"`. Everything fits on a screen 360 px wide without scrolling sideways.
- New colors in `globals.css`: `--on-ink-muted` `#C9CED8` (second text on dark cards, whose
  background is `--ink`) and `--success` `#1F7A4D` (`home.joined`, on `--surface-sunken`).

## 8. Texts
| Key | Ukrainian | English |
|---|---|---|
| `menu.label` | Меню | Menu |
| `menu.home` | Головна | Home |
| `menu.group` | Група | Group |
| `menu.profile` | Профіль | Profile |
| `menu.groupDisabled` | Приєднайтеся до сніданку, щоб побачити групу | Join a breakfast to see your group |
| `home.joinTabTitle` | Приєднатися до сніданку | Join a breakfast |
| `home.city` | Одеса · центр | Odesa · centre |
| `home.hello` | Вітаємо, {name}! | Hi, {name}! |
| `home.joinTitle` | Познайомтеся з новими людьми за сніданком | Meet new people over breakfast |
| `home.joinText` | Натисніть кнопку, і ми знайдемо вам групу на найближчі вихідні. Субота або неділя, 11:00. | Tap the button and we'll find you a group for the nearest weekend. Saturday or Sunday, 11:00. |
| `home.join` | Приєднатися до сніданку | Join a breakfast |
| `home.joining` | Шукаємо групу… | Finding a group… |
| `home.joinAgain` | Приєднатися можна раз на тиждень. Наступного разу — з {date}. | You can join once a week. Next time: from {date}. |
| `home.joined` | Ви в групі | You're in |
| `home.place` | Кафе в центрі Одеси | Café in the centre of Odesa |
| `home.seeGroup` | Переглянути групу | See your group |
| `home.howTitle` | Як це працює | How it works |
| `home.how1` | Ми підбираємо групу: від 3 до 5 людей | We find you a group of 3 to 5 people |
| `home.how2` | Потрібно щонайменше 3 людини, інакше сніданок скасовується | At least 3 people are needed, otherwise the breakfast is cancelled |
| `home.how3` | У кафе кожен платить за себе | Everyone pays for their own order at the café |
| `group.tabTitle` | Моя група | My group |
| `group.titleSaturday` | Сніданок у суботу | Saturday breakfast |
| `group.titleSunday` | Сніданок у неділю | Sunday breakfast |
| `group.looking` | Шукаємо людей | Looking for people |
| `group.forming` | Група збирається | Your group is coming together |
| `group.count` | `{count, plural, one {У групі # людина} few {У групі # людини} other {У групі # людей}}` (ICU plural) | `{count, plural, one {# person in the group} other {# people in the group}}` (ICU plural) |
| `group.needed` | `{count, plural, one {Потрібна ще # людина} few {Потрібно ще # людини} other {Потрібно ще # людей}}` (ICU plural) | {count} more needed |
| `group.shared` | Спільне для всіх: {interests} | You all share: {interests} |
| `group.members` | Ваша група | Your group |
| `group.you` | Ви | You |
| `group.alone` | Ви перші! Щойно хтось приєднається, ви побачите профіль тут. | You're the first! When someone joins, you'll see their profile here. |

## 9. Acceptance criteria
Screen tests work as in 01-sign-in-screens.md, section 8. Unless a criterion says otherwise, the clock is
Monday 4 January 2027, 12:00 in Kyiv, and the breakfast is on Saturday 9 January.

- AC-05-30 (test): Each of the 15 cells of the table in section 3 has one case in `uk` and one in `en`. The tab titles are
  as in section 3, for `/home` with and without a breakfast.
  `/home` and `/group` have no language switch.
- AC-05-31 (test): After a correct code with `isNewUser` false, on `/sign-up` with an account, and after **Done** and
  **Skip** in step 3, the app opens `/<lang>/home`.
- AC-05-32 (test): Opening `/en/home` with the saved language `uk` sends one `PATCH /me` with `{"language": "en"}`; with
  `en` saved, and when `/home` sends the person to a profile step, nothing.
- AC-05-33 (test): The menu is on the three pages, with the right item marked. **Group** is a link only with an
  upcoming breakfast; otherwise it has `aria-disabled="true"` and the description.
- AC-05-34 (test): `/home` without a breakfast shows the first name, the Join card and the three sentences; with
  a breakfast the joined card with date, count, one photo for each member and the link to the group, and no Join button.
- AC-05-35 (test): **Join**, tapped twice, sends one `POST` with the language of the page and shows `home.joining`.
- AC-05-36 (test, one case per row): The answers in the table of 5.1 show what it says. With no answer, the error appears after
  20 seconds and not at 19.999 seconds. `nextAvailableWeek`
  `2027-01-16` shows `11 січня` and `11 January`; `2027-04-03` shows `29 березня` and `29 March`.
- AC-05-36b (test): For a user who is `left` in the breakfast of Saturday 9 January, `/home` opened on Tuesday 5 January and on Sunday
  10 January 23:59 shows the grey button, which sends nothing when tapped, and `home.joinAgain` with `11 січня` or
  `11 January`, linked to the button with `aria-describedby`. On Monday 11 January 00:00 the button works. The same for a user who
  is `arrived`, from Saturday 9 January 11:30. With a cancelled breakfast the button works.
- AC-05-37 (test): `/group` with 1, 2, 3 and 5 members: 1 and 2 show `group.looking` with "Потрібно ще 2 людини" and
  "Потрібна ще 1 людина"; 3 and 5 show `group.forming` without `group.needed`. `group.alone` is shown only with 1.
  `group.count` is "У групі 1 людина", "У групі 2 людини", "У групі 3 людини" and "У групі 5 людей".
- AC-05-37b (test): On `/group` and on the joined card of `/home`, 1, 2, 3, 4 and 5 members show 1, 2, 3, 4 and 5 photos and 2, 1, 0, 0 and
  0 dashed spots.
- AC-05-38 (test): Each member card shows the values of section 6, without the job line and icebreakers if there are none. The user's
  own card shows `group.you`. The order is that of the API.
- AC-05-39 (test): `group.shared` shows only interests of all members: with `coffee, books, yoga`, `books, coffee, art` and
  `coffee, books, wine` it is `Кава і Книги` and `Coffee and Books`. It is not shown with one member or with nothing in common.
- AC-05-40 (test): What the server sends for `/home` and `/group`, that is the HTML and all values handed to components in the
  browser, contains no phone, email, birth date, gender or user ID of any
  member, also not of the user. Every such value in the test data is unique, so that it can be searched for.
- AC-05-41 (test): The day and time are as in section 7 with the time zone `America/New_York` set in the test, for Saturday 9 January and
  Sunday 28 March 2027 (`Неділя, 28 березня, 11:00`), with the matching title.
- AC-05-42 (test): A name, job line or answer with `<b>x</b>` is shown as text.
- AC-05-43 (test): On `/home` and `/group`, `pageshow` with `persisted` true reloads once, with false not at all.
- AC-05-44 (test): `/group` shows the group on Saturday 9 January at 11:29:59 and sends to `/home` at 11:30:00.
- AC-05-45 (test): `globals.css` has the two new colors with the values of section 7.
- AC-05-46 (manual, by the developer or reviewer): With `next build` and `next start`, the answers for `/home` and `/group`
  have a `Cache-Control` header that contains `no-store`, and `/uk` and `/en` are still static.
- AC-05-47 (manual, by the developer): At 360 and 390 px, in both languages, with 1 and 5 members: (a) the elements and
  their order as in sections 4 to 6, (b) the page is not wider than the screen, (c) after scrolling to the end, the last
  element ends above the menu, (d) links, buttons and menu items are at least 44 px high.
- AC-05-48 (manual): On dev, Valerii joins as `woman1@razom.test` and as `man1@razom.test` on his phone; both are in the same
  group and see each other's profile and photo.

## 10. Edge cases
- EC-05-20: No answer to **Join** in 20 seconds, but the server saved it → the next tap gives `ALREADY_JOINED`, and the
  group opens (AC-05-36).
- EC-05-21: The breakfast was joined in another tab → the same (AC-05-36).
- EC-05-22: The breakfast ends while `/group` is open → it stays until the page is loaded again; then `/home` (AC-05-44).
- EC-05-23: The breakfast is over, but the week is not → the Join card has the grey button and the date
  (AC-05-36b).
- EC-05-24: Somebody joins while the page is open → visible after the page is loaded again. The same for somebody who leaves, whose photo may
  then be missing. Accepted for the MVP, no test.
- EC-05-25: A photo cannot be loaded → its circle stays yellow; the name is next to it. No extra test.
- EC-05-27: The upcoming breakfast is cancelled → the Join card is shown with the notice of 07-checks.md, section 7. Nothing
  cancels breakfasts before that. The button works (AC-05-36b).
- EC-05-28: A second tap while the first request is still running on the server → joins run one after another, so the second
  gets `ALREADY_JOINED` (05-join.md, AC-05-17b).
- EC-05-29: A member without a photo → not possible, because joining needs one and photos cannot be deleted. If support
  deletes one, the yellow circle is shown. No test.
- EC-05-30: The nearest weekend can no longer be joined → "nearest" then means the first one that can (05-join.md, 4.3).
- EC-05-31: A group of 3 or more with men only → `group.forming` too; the 12 h check decides (F-07). No test.
- EC-05-32: The saved language differs and only `/group` is opened → nothing is saved; `/home` and `/account` do it. No test.
- EC-05-26: The person opens the start page `/<lang>` while signed in → it shows **Sign in**, which leads to `/home`
  (AC-05-31).

## 11. States
| Upcoming breakfast | `/home` | `/group` | **Group** in the menu |
|---|---|---|---|
| none | Join card | sends to `/home` | disabled |
| none, weekly limit reached | Join card with the grey button and the date | sends to `/home` | disabled |
| fewer than 3 members | joined card | label `group.looking` | link |
| 3 to 5 members | joined card | label `group.forming` | link |

## 12. Out of scope
- Confirming and leaving, and their deadlines on the pages: 06-confirm-leave.md.
- The 24 h and 12 h checks and what a person sees after a cancellation (F-07), the café (F-08), emails (F-09),
  check-in (F-03), reporting and the safety button (F-11).
- Past breakfasts. How long members may read each other's profiles through the API after a breakfast is decided in a later spec.
- The price: payment comes later (F-16), so the app does not mention it yet.

## 13. Success metrics
- Primary: AC-05-48 passes.
- After launch: at least 50% of users with a finished profile join within 7 days (`profile_completed` → `joined`).
- Guardrail: signing in and editing the profile work as before.

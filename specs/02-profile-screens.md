# 02 — Profile screens

**Status:** ready (v1)
**Depends on:** _core.md, 02-profile.md, 01-sign-in-screens.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.5.0 (`updateMe`, `uploadPhoto`, `getPhoto`, `logout`)
**Picture:** /specs/assets/02-profile-screens.png (approved by Valerii)
**FRS item:** F-02 (FR-02.1 to FR-02.6)
**Jira:** RAZ-21

IDs continue after those of 02-profile.md with a gap on purpose: criteria from AC-02-30, edge cases from
EC-02-10.
Where the picture and this text differ, the text wins.

## 1. Goal
A new person completes a profile on their phone in a few minutes, is taken to what is still missing, and
can change the profile later.

## 2. User stories
- US-02-4: As a new person, I want three short steps, so that I don't give up.
- US-02-5: removed; the photo is required in step 1.
- US-02-6: As a user, I want to see my profile the way my group will see it.

## 3. Pages
| Address | What |
|---|---|
| `/<lang>/profile/about` | step 1 (section 5) |
| `/<lang>/profile/interests` | step 2 (section 6) |
| `/<lang>/profile/icebreakers` | step 3 (section 7) |
| `/<lang>/account` | the finished profile; an unfinished one goes to the step where something is missing (section 8); replaces "You're signed in" |

- **Who sees what** works as for `/account` in 01-sign-in-screens.md, section 4: an account sees the
  page, `UNAUTHORIZED` and `ACCOUNT_REMOVED` go to `/<lang>/sign-up`, and `SERVICE_UNAVAILABLE` shows
  only its text. The server fills in the saved values before showing the page.
- After a correct code (01-sign-in-screens.md, section 4) the app opens `/<lang>/profile/about` if the
  answer has `isNewUser` true, otherwise `/<lang>/home` (05-join-screens.md).
- Every step can be opened at any time, also before the steps ahead of it.
- Tab titles, also in the 503 case: `profile.aboutTitle`, `profile.interestsTitle`,
  `profile.icebreakersTitle` and, on `/account`, `account.tabTitle`.

## 4. Rules for all three steps
- Top: back button, progress bar and `profile.step` ("1 of 3"). The three steps have
  no language switch, as in the picture; it is on `/account` (14-languages.md, section 3.2). Back goes to the step before; from step 1 to
  `/account` if the profile is complete, otherwise to the start page `/<lang>`. It sends nothing. On steps 2
  and 3, choices that were not saved are lost. The typed values of step 1 are kept in the browser (5.4).
- The main button checks the values, saves with one `PATCH /me` and opens the next page. While it
  runs, the button shows `profile.saving`, a second press sends nothing, and the fields and the back
  button cannot be used.
- A first check happens in the browser with the same rules and texts as in 02-profile.md, 4.1. The
  code of these rules is shared, not written twice, and "today" is the date in Europe/Kyiv here too.
  With a wrong value nothing is sent.

| Answer of `PATCH /me` | What the person sees |
|---|---|
| 200 | the next page |
| 400 with `fields` | each text under its field; fields that are not on the page are ignored |
| 409 `BIRTHDATE_LOCKED`, `GENDER_LOCKED` or `EMAIL_LOCKED` | the error's text under that field |
| 401, 403 | the app opens `/<lang>/sign-up` |
| anything else, also 400 without `fields` or only with fields that are not on the page, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` above the button |

- Changing a field removes its error. The first field with an error gets the focus.
- Every request sets `Accept-Language` as in 01-sign-in-screens.md, section 6. The texts in
  `fields` are shown as the API sends them; every other error text comes from the message files by its
  code.
- Profile data is never put in the page address or written with `console`.
- Every field has a visible label; errors have `role="alert"` and are linked to their field.
- After saving, the app opens the next page with a full page load, so that no old data is shown.
- The browser's own back and forward buttons never show an old copy of the four pages of section 3. If
  the browser brings a page back from its memory (`pageshow` with `persisted` true), the app calls
  `location.reload()` once. The `Cache-Control` header of the four pages contains `no-store`, so
  that the browser does not keep a copy of them either. A saved step then shows the saved values, with the panel
  of 5.2 closed. For values that were not saved, the same rules apply as for the back button of the page:
  step 1 keeps them, also when they were typed after an earlier save (5.4); steps 2 and 3 lose them.
- New colors in `globals.css`: `--sun` `#FFC42E` (progress bar, chosen chips and gender) and
  `--sun-soft` `#FFF8E6` (photo circle and icebreaker cards). Errors use `--danger` of
  01-sign-in-screens.md, section 6.
- Everything fits on a screen 360 px wide without scrolling sideways, and buttons, chips and links are
  at least 44 px high.

## 5. Step 1: about you
### 5.1 Fields
| Field | Details |
|---|---|
| First name | `autocomplete="given-name"` |
| Birth date | text field, number keyboard, always day, month, year; see below. `profile.birthDateHint` under it |
| Gender | two buttons, none chosen at first; pressing the other one changes it until it is saved, and it cannot be taken off again. `profile.genderHint` under them |
| Email | only if `signInMethod` is `telegram`; email keyboard, `autocomplete="email"` |

- **Typing the birth date:** the app keeps the digits, at most 8, and puts a dot before the 3rd and the
  5th: `14`, `14.0`, `14.05`, `14.05.1`. A dot typed after one digit of the day or month puts a `0`
  before it, if it is typed at the end: `14.5.1993` becomes `14.05.1993`. Any other dot and all other characters are ignored.
  Backspace at the end removes the last digit, together with a dot in front of it.
- Changes in the middle of the birth date. After every change the dots move to their places. The cursor stands
  after the digits that were on its left and were not removed, plus the new ones, and before a dot, not after
  it.
  - Backspace, Delete, cutting and typing over a selection remove the digits and never add a `0`. While a
    digit is missing, the later digits move one place to the left.
  - Backspace right after a dot and Delete right before a dot remove nothing. The cursor steps over the dot;
    only this Delete puts it after a dot.
  - Digits are `0` to `9`. First the selected text is removed, also when only ignored characters, such as
    `a`, are typed or pasted over it. Then the new characters are added one by one; a
    digit that would be the 9th is ignored. A longer paste is therefore cut, not refused.
  - With only a dot selected, Backspace and cutting remove no digit and leave the cursor before the dot,
    Delete leaves it after the dot, and a new digit is added at that place.
  - A dot, typed or pasted, can add a `0` only when no digit stands on the right of the cursor after the
    selected text is removed. Otherwise it is ignored. Dots that are already in the field never add a `0`.
    The added `0` counts as a digit.
  - A date filled in by the browser counts as a paste over the whole text.
  - The app does not use key events, because the keyboard of a phone may not send them. It uses the `input`
    event: the text before and after the change, the cursor after it, and the `inputType`. Delete is the
    `inputType` `deleteContentForward`. Any other change, such as deleting a whole word, is handled in the same way: from the
    old text to the new text, with the cursor where the browser put it.
  - A tap, a click or an arrow key changes no text, so the app does not move the cursor then. It may stand on
    either side of a dot.

  | Text, `\|` is the cursor | Change | Result |
  |---|---|---|
  | `14\|.05.1993` | Backspace, then `5` | `1\|0.51.993`, then `15\|.05.1993` |
  | `14.05\|.1993` | Backspace, then `6` | `14.0\|1.993`, then `14.06\|.1993` |
  | `14.05.1993\|` | Backspace, then `4` | `14.05.199\|`, then `14.05.1994\|` |
  | `14.\|05.1993` | Backspace | `14\|.05.1993` |
  | `14\|.05.1993` | Delete | `14.\|05.1993` |
  | `14.\|05.1993` | Delete | `14\|.51.993` |
  | `14.[05].1993`, the month selected | `12` | `14.12\|.1993` |
  | `14.[05].1993`, the month selected | `a` | `14\|.19.93` |
  | `14\|.05.1993` | `9` | `14\|.05.1993` |
  | `1\|4.05.1993` | a dot | `1\|4.05.1993` |
  | `1\|0.51.993` | pasting `5` | `15\|.05.1993` |
  | any date, all selected | pasting `14.5.1993` or `1405199312` | `14.05.1993\|` |
  | `\|05.19.93` | pasting `5.` | `5\|0.51.993` |
  | `1\|4.05.1993` | pasting `5.` | `1\|4.05.1993` |
  | `14.05.1\|93` | pasting `9.` | `14.05.19\|93` |
  | `1\|` | a dot | `01\|` |
  | `14.5\|` | a dot | `14.05\|` |
  | `14\|` | pasting `.5.1993` | `14.05.1993\|` |
  | `14.05.1\|` | a dot | `14.05.1\|` |
  | `14[.]05.1993`, the dot selected | Backspace | `14\|.05.1993` |
  | `14[.]05.1993`, the dot selected | Delete | `14.\|05.1993` |
  | `14[.]01.993`, the dot selected | `6` | `14.6\|0.1993` |
- `PATCH` has all fields of this step: first name, and if they are on the page and not locked,
  birth date, gender and email.
- All of them are required, and so is the photo (5.3).
- A saved birth date is shown, cannot be changed, and has `profile.birthDateLocked` below instead of
  the hint. It is not sent or checked again, so a user who
  turned 46 can still save this step.
- A saved gender is shown, both buttons are disabled, and `profile.genderLocked` is below instead of the hint. It is
  not sent again.

### 5.2 Birth date check
When the birth date is not saved yet and all fields are right, **Continue** first opens a panel over
the page: `profile.checkTitle`, the date in words (`14 травня 1993`, `14 May 1993`), `profile.checkAge`,
`profile.checkText` and two buttons.
- `profile.checkYes` saves the step.
- `profile.checkNo`, the Escape key or a tap outside closes the panel, saves nothing and puts the
  focus in the birth date field.
- The panel is a dialog for screen readers, and the focus stays inside it.
- While saving, `profile.checkYes` shows `profile.saving` and cannot be pressed again, and
  `profile.checkNo`, Escape and a tap outside do nothing until the answer is there. If saving fails, the panel closes and the error is shown
  on the page.
- The date in words comes from `Intl.DateTimeFormat` for `uk` and `en-GB` (day, long month, year),
  without `р.` at the end.

### 5.3 Photo
- The circle and the text next to it open the phone's photo picker (camera or gallery, images only).
- The chosen photo is prepared in the browser and sent at once with `PUT /me/photo`, without waiting
  for **Continue**.
- Preparing: the photo is opened by the browser itself, turned upright and drawn as JPEG with quality
  0.9. It is made smaller, never larger: the scale is the larger one of 1080 ÷ longer side and
  400 ÷ shorter side, at most 1. Examples: 4032 × 3024 → 1080 × 810; 4000 × 1000 → 1600 × 400;
  600 × 500 stays.
- The server uses the same formula (02-profile.md, section 5), so such a photo keeps its size.
- Both sides are rounded to whole pixels with `Math.round`. Example: 4000 × 3001 → 1080 × 810.
- The hidden data of the original, such as the location, therefore never leaves the phone.
- While it runs, the circle shows `profile.photoSending`, a new photo cannot be chosen, and **Continue**
  waits: it can be pressed only when the upload has ended.
- The photo is required. **Continue** without a saved photo shows `profile.photoMissing` under the photo,
  together with the errors of the other fields, and sends nothing. It replaces the error of an upload that
  failed. Choosing a photo removes this error. The photo is
  checked together with the fields and comes first in the order of the page, so it gets the focus first.
  Without a photo the birth date panel (5.2) does not open. Only the browser checks this; on the server a
  profile without a photo is not complete (02-profile.md).
- Success: the new photo in the circle, `profile.photoDone` and `profile.photoChange`. A photo that was
  saved earlier is shown in the same way, with the same two texts, when the page opens.

| Situation | Text under the photo |
|---|---|
| The browser cannot open the file | `errors.UNSUPPORTED_FORMAT` |
| 400 `IMAGE_TOO_SMALL`, 415 `UNSUPPORTED_FORMAT` | the error's text |
| any 413 | `errors.FILE_TOO_LARGE` |
| 401, 403 | the app opens `/<lang>/sign-up` |
| anything else, no connection or no answer in 60 seconds | `errors.SERVICE_UNAVAILABLE` |

- After an error the old photo, if any, stays, and another one can be chosen, also the same file again.
- Photos are shown in a circle, cut around the middle. The text for screen readers is
  `profile.photoAlt`.

### 5.4 Coming back to the page
Opening the camera can make a phone reload the page. The app therefore keeps the typed first name,
birth date, gender and email in `sessionStorage` until the step is saved, the person signs out, or an
answer is 401 or 403. After saving, nothing is kept until the person changes a field of step 1 again; from
then on the values of the step are kept as before. They are kept together with the account's ID and are filled in again only for the
same account; otherwise they are deleted. When kept values and saved values differ, the kept ones are shown, because
they are what the person typed last. This is so for the first name and, if it is on the page,
the email, also when a field was emptied. A saved birth date and a saved gender always win. If `sessionStorage` cannot be used, everything else still works.

### 5.5 Signing out
While the profile is not complete, `account.signOut` stands under **Continue** and works as in
01-sign-in-screens.md, section 4. It cannot be used while the step is being saved. With a complete profile it is only on `/account`.

## 6. Step 2: interests
- The five groups and 30 interests of 02-profile.md, section 7, in that order. Each interest is a
  button that can be on or off (`aria-pressed`).
- `profile.count` shows how many are chosen. With 7 chosen, the others cannot be pressed until one is
  taken off.
- **Continue** with fewer than 3 shows `fieldErrors.interests` above the button and sends nothing.
- The interests are sent in the order they were chosen: first the saved ones, then new ones. One that is
  taken off and chosen again goes to the end.

## 7. Step 3: icebreakers
- `profile.jobLabel` with a field for at most 80 characters, and two cards, each with a question, a
  field for at most 120 characters and a counter such as `41 / 120`. No more can be typed; a longer
  pasted text is cut. A
  character is one Unicode code point, as in 02-profile.md. An error of the API for `jobLine` is shown
  under its field, one for `icebreakers` under the second card. The counter counts what is in the field, also
  spaces at the ends.
- The cards start with the saved answers in their order, and then with the first questions of
  02-profile.md, section 7, that are not on the other card.
- `profile.otherQuestion` shows the next question of that list, after the last one the first, and skips
  the one on the other card. The typed answer stays. The field shows an example,
  `icebreakerHints.<id>`.
- **Done** (`profile.done`) saves the job line and the cards that have an answer, and opens `/<lang>/home`
  (05-join-screens.md).
  A card without an answer, or with only whitespace, is left out. Empty fields clear what was saved.
- `profile.skip` opens `/<lang>/home` and saves nothing.

## 8. `/<lang>/account`
**Profile complete** (`profileComplete` is true): photo, first name and age (`Olena, 33`), the job line
if there is one, the interests in their saved order, each icebreaker question with its answer,
`account.asGroup`, the button `account.edit` → `/<lang>/profile/about`, and `account.signOut`.

**Not complete:** the page is not shown. The server sends the person to `/<lang>/profile/about` if the first
name, birth date, gender, email or photo is missing, otherwise to `/<lang>/profile/interests`. The page
"Almost done" that the picture shows was removed.

- The age is calculated by the server, as in 02-profile.md, section 3.
- **Sign out** works as in 01-sign-in-screens.md, section 4.
- **Language:** if the saved `language` differs from the language of the page, the app sends
  `PATCH /me` with the page's language when `/home` or `/account` opens. The person sees nothing of it, whatever the
  answer is, also 401. Somebody who opens neither keeps the old value; accepted. The page address always decides which language is shown.

## 9. Changes to the server
**Photos:** the server built in RAZ-20 makes the longer side at most 1080 px. It gets the size formula of
5.3, which 02-profile.md, section 5, now describes.

**Control characters:** before this spec, a character such as U+0000 in a text gave 503. The rule in
02-profile.md, 4.1: "tidied" also removes control characters (Unicode category Cc) that are not whitespace, and lone
surrogates. An email address with such a character is `INVALID_EMAIL`, also in `/auth/code` and
`/auth/verify`.

## 10. Texts
`account.title` and `account.text` are deleted. `errors.*`, `fieldErrors.*`, `interests.*`,
`interestGroups.*`, `icebreakers.*` and `account.signOut` exist already.

| Key | Ukrainian | English |
|---|---|---|
| `profile.step` | {step} з 3 | {step} of 3 |
| `profile.aboutTitle` | Про вас | About you |
| `profile.aboutText` | Група побачить ваше фото, ім'я та вік. | Your group will see your photo, name and age. |
| `profile.photoAdd` | Додайте фото | Add a photo |
| `profile.photoWhy` | Щоб група впізнала вас у кафе | So your group can find you at the café |
| `profile.photoSending` | Завантажуємо… | Uploading… |
| `profile.photoDone` | Гарне фото! | Nice photo! |
| `profile.photoChange` | Змінити | Change |
| `profile.photoMissing` | Додайте фото, щоб продовжити. | Add a photo to continue. |
| `profile.photoAlt` | Ваше фото | Your photo |
| `profile.firstName` | Ім'я | First name |
| `profile.firstNamePlaceholder` | Як до вас звертатися? | What should we call you? |
| `profile.birthDate` | Дата народження | Birth date |
| `profile.birthDatePlaceholder` | ДД.ММ.РРРР | DD.MM.YYYY |
| `profile.birthDateHint` | Razom для людей 20–45 років | Razom is for people aged 20–45 |
| `profile.birthDateLocked` | Дату народження змінити не можна. | The birth date can't be changed. |
| `profile.gender` | Стать | Gender |
| `profile.genderHint` | Після збереження змінити не можна. | You can't change it after saving. |
| `profile.genderLocked` | Стать змінити не можна. | The gender can't be changed. |
| `profile.female` | Жінка | Woman |
| `profile.male` | Чоловік | Man |
| `profile.email` | Пошта для нагадувань | Email for reminders |
| `profile.continue` | Продовжити | Continue |
| `profile.saving` | Зберігаємо… | Saving… |
| `profile.back` | Назад | Back |
| `profile.checkTitle` | Перевірте дату народження | Check your birth date |
| `profile.checkAge` | `Вам {age, plural, one {# рік} few {# роки} other {# років}}` (ICU plural) | You're {age} |
| `profile.checkText` | Після збереження змінити її не можна. | You can't change it after saving. |
| `profile.checkYes` | Усе правильно | It's correct |
| `profile.checkNo` | Виправити | Correct it |
| `profile.interestsTitle` | Що вам цікаво? | What are you into? |
| `profile.interestsText` | Оберіть від 3 до 7. Так групі буде легше знайти спільні теми. | Choose 3 to 7. It helps your group find things to talk about. |
| `profile.count` | Обрано {count} з 7 | {count} of 7 chosen |
| `profile.icebreakersTitle` | Розтопіть лід | Break the ice |
| `profile.icebreakersText` | Кілька слів, щоб групі було легше почати розмову. Це необов'язково. | A few words to help your group start talking. This is optional. |
| `profile.jobLabel` | Чим ви займаєтеся? | What do you do? |
| `profile.jobPlaceholder` | Напр., вчителька в школі | E.g. school teacher |
| `profile.otherQuestion` | Інше | Another |
| `profile.otherQuestionLabel` | Обрати інше запитання | Choose another question |
| `profile.done` | Готово | Done |
| `profile.skip` | Пропустити | Skip |
| `account.tabTitle` | Мій профіль | My profile |
| `account.asGroup` | Так вас бачитиме ваша група. | This is how your group will see you. |
| `account.edit` | Редагувати профіль | Edit profile |

| `icebreakerHints.` | Ukrainian | English |
|---|---|---|
| `ideal_saturday` | Напр., пробіжка біля моря, а потім неспішна кава | E.g. a run by the sea, then a slow coffee |
| `ask_me` | Напр., мою подорож Карпатами | E.g. my trip to the Carpathians |
| `lately` | Напр., керамікою та старими картами міста | E.g. pottery and old city maps |
| `best_breakfast` | Напр., сирники в моєї бабусі | E.g. my grandma's syrnyky |
| `talk_for_hours` | Напр., старе кіно або футбол | E.g. old movies or football |
| `favorite_place` | Напр., Ланжерон рано-вранці | E.g. Lanzheron early in the morning |
| `learn_this_year` | Напр., кататися на сапі | E.g. to paddle a SUP |
| `make_me_laugh` | Напр., показати відео з котами | E.g. you show me cat videos |

## 11. Acceptance criteria
Screen tests work as in 01-sign-in-screens.md, section 8. The browser's work with pictures is
replaced in tests; the calculation of the size is a separate function with its own test.

- AC-02-30 (test): For each of the four pages: an account sees it; `UNAUTHORIZED` and
  `ACCOUNT_REMOVED` go to `/<lang>/sign-up`; `SERVICE_UNAVAILABLE` shows only its text; the tab title is
  right. In both languages.
- AC-02-31 (test): After a correct code, `isNewUser` true opens `/<lang>/profile/about` and false
  opens `/<lang>/home`.
- AC-02-32 (test): Step 1 shows the saved values. The email field is there for a Telegram account and
  not for an email account. A saved birth date and a saved gender are shown, cannot be changed and are not sent.
  Without a saved gender the buttons work and `profile.genderHint` is shown.
- AC-02-33 (test): Typing `14051993`, `14.05.1993` and `14.5.1993` each shows `14.05.1993`; `a`, `-` and
  a 9th digit are ignored. From `14.05`, Backspace gives `14.0` and then `14`. `PATCH` gets
  `1993-05-14`. For every row of the table in 5.1, the test sets
  the cursor or the selection in the field, does the change with `user-event`, and checks the text and that
  the cursor (`selectionStart` and `selectionEnd`) is at `|`; after "then" the next change follows. One
  `input` event that replaces the whole text with `14.5.1993`, as when the browser fills it in, gives
  `14.05.1993`. With `14.01.993` in the field and the other fields right, **Continue** shows `fieldErrors.birthDate` and sends nothing.
  The test also sends `input` events without key events, as a phone does:

  | Text before | `inputType` | Text and cursor from the browser | Result |
  |---|---|---|---|
  | `14.05.1993` | `deleteContentBackward` | `14.0\|.1993` | `14.0\|1.993` |
  | `14.05.1993` | `deleteContentForward` | `14\|05.1993` | `14.\|05.1993` |
  | `14.01.993` | `insertText` | `14.06\|1.993` | `14.06\|.1993` |
  | `14.05.1993` | `deleteByCut` | `14.\|.1993` | `14\|.19.93` |
  | `10.51.993` | `insertFromPaste` | `15\|0.51.993` | `15\|.05.1993` |
  | `14.05.1993` | `deleteWordBackward` | `14.\|.1993` | `14\|.19.93` |

  Moving the cursor with an arrow key to either side of a dot leaves it there.
- AC-02-34 (test): With the clock at 27 December 2026: an empty form of a Telegram account
  shows `profile.photoMissing`, `fieldErrors.firstName`, `fieldErrors.birthDate`, `fieldErrors.gender` and
  `errors.INVALID_EMAIL` and sends nothing; `31.02.1993` and `14.05` show `fieldErrors.birthDate`; `28.12.2006`
  and `27.12.1980` show `fieldErrors.age`; `27.12.2006` and `28.12.1980` open the panel; changing a field
  removes its error; the first wrong field gets the focus.
- AC-02-35 (test): With right values, **Continue** opens the panel with the date in words and the age,
  and sends nothing yet. `checkYes`, pressed twice, sends one `PATCH` and opens step 2: with first name,
  birth date, gender and email for a Telegram account, without email for an email account. `checkNo`,
  Escape and a tap outside close it, send nothing and put the focus in the birth date field. While the `PATCH`
  runs, these three do nothing. Tab stays inside the panel. After a 500 the panel is closed and the error is on the page. The age 21,
  33 and 25 gives `21 рік`, `33 роки`, `25 років`.
- AC-02-36 (test): With a saved birth date there is no panel, also when the person is 46.
- AC-02-37 (test, one case per row): The answers in the table of section 4 show what it says, on each
  step where they can happen (`BIRTHDATE_LOCKED`, `GENDER_LOCKED` and `EMAIL_LOCKED` only on step 1). Every `PATCH` and
  `PUT` has `Accept-Language` equal to the page language. While saving, a second press sends nothing.
- AC-02-38 (test): The size function of the browser gives the three examples of 5.3, and 3024 × 4032 →
  810 × 1080. The server stores a 4000 × 1000 picture as 1600 × 400 and does not change the size of a
  1600 × 400 one. 4000 × 3001 gives 1080 × 810.
- AC-02-39 (test): Choosing a photo sends one JPEG in the field `photo`. While it runs, the text is
  shown and **Continue** cannot be pressed. After 200 the new address is shown in the circle.
- AC-02-40 (test, one case per row): The situations in the table of 5.3 show what it says. The old photo
  stays, and the same file can be chosen again.
- AC-02-41 (test): After a reload, the typed values of step 1 are there again. They are deleted after
  saving, after signing out and after a 401, and are not shown to another account. With `sessionStorage` throwing on every use, step 1 still works.
- AC-02-42 (test): Step 2 shows 30 interests in five groups with the saved ones on. The 8th cannot be
  chosen. With 2, the error is shown and nothing is sent. `PATCH` has them in the order chosen.
- AC-02-43 (test): Step 3 starts with the saved answers, or with `ideal_saturday` and `ask_me`.
  `otherQuestion` never shows the question of the other card, goes from the last to the first, and
  keeps the answer.
- AC-02-44 (test): 80 × `😀` fits in the job line and 120 × `😀` in an answer, and both are saved by
  `PATCH /me`. The next character is not accepted. Pasting 200 × `😀` leaves 120 whole ones and the
  counter `120 / 120`. An answer with only spaces is left out.
- AC-02-45 (test): **Done** sends the job line and only the cards with an answer; with everything empty it
  sends `null` and `[]`. **Skip** sends nothing. Both open `/<lang>/home`.
- AC-02-46 (test): `/account` shows a complete profile as in section 8, without the job line and
  icebreakers if there are none. Phone, email and birth date are not in the page.
- AC-02-47 (test): `/account` sends to the right step for: nothing saved, only step 1 without a photo,
  everything but the photo, everything but the email, and everything but the interests.
- AC-02-48 (test): Opening `/en/account` with the saved language `uk` sends one `PATCH` with
  `{"language": "en"}`; with `en` saved, nothing. If it fails, the page stays as it is.
- AC-02-49 (test): Back goes to the step before, and from step 1 to `/account` with a complete
  profile or `/<lang>` with an unfinished one, without a request. After
  coming back to step 1 the typed values are there, also when others are saved.
- AC-02-50 (test): Every field is found by its label, each error is linked to its field, chips have
  `aria-pressed`, and the panel has `role="dialog"` with its title as the name.
- AC-02-51 (test): A name, job line or answer with `<b>x</b>` is shown as text, never as HTML.
- AC-02-52 (test): U+0000 in the job line or an answer is removed and the rest is saved. A lone surrogate
  too. In an email it gives 400: `INVALID_EMAIL` in `/auth/code` and `/auth/verify`, and its text under
  `email` in `fields` of `PATCH /me`.
- AC-02-53 (manual): At 360 and 390 px wide, in both languages: (a) the elements and their order as in
  the picture, (b) `--sun` for chosen chips and gender,
  progress, and `--danger` for errors, (c) no sideways scrolling, (d) the panel fits on the screen, (e) buttons, chips and links at
  least 44 px high.
- AC-02-54 (manual): Valerii fills in his whole profile on his phone on dev, with one photo from the
  camera and one from the gallery, sees it on `/account`, changes the interests and signs out.
- AC-02-55 (test): On each of the four pages, `pageshow` with `persisted` true calls `location.reload()`
  exactly once, and with `persisted` false not at all. Then, for a Telegram account:
  step 1 is saved with the first name `Olena`, and `sessionStorage` has no values of the step. Step 1,
  rendered again with the saved profile, shows the saved values with the birth date and the gender locked, without the
  panel. The first name is changed to `Zorianna` and another email is typed,
  without saving. Step 1, rendered again with the same saved profile, shows these two new values and the
  saved, locked birth date and gender.
- AC-02-56 (test): While all three steps are filled in and saved, also with a 400 and a 500 answer, no
  page address and no call of any `console` method contains the first name, birth date (as typed or as
  sent), email, job line or an answer. The test uses values that cannot be part of an address by
  accident, such as the first name `Zorianna` and the job line `Qwertyjob`.
- AC-02-57 (manual, by the developer or reviewer): With `next build` and `next start`, the answer for each
  of the four pages, opened by a signed-in account, has a `Cache-Control` header that contains `no-store`.
- AC-02-58 (test): On step 1, a 400 with `fields` for `firstName` and `nickname`, a made-up field, shows only the text under
  the first name. With `nickname` alone, `errors.SERVICE_UNAVAILABLE` is shown.
- AC-02-59 (test): Step 1 with a saved photo shows it in the circle, with `profile.photoDone` and
  `profile.photoChange`.
- AC-02-60 (test): `globals.css` has `--sun: #FFC42E` and `--sun-soft: #FFF8E6`.
- AC-02-61 (test): Without a photo, **Continue** on step 1 shows `profile.photoMissing` under the photo, moves
  the focus there and sends nothing, also after an upload that failed. After an upload the step can be saved.
- AC-02-62 (test): Step 1 has `account.signOut` only while the profile is not complete. It signs out,
  deletes the typed values and opens `/<lang>`. It cannot be used while the step is saved.

## 12. Edge cases
- EC-02-10: The face is not in the middle of the photo → it may be cut in the circle. Choosing a part of
  the photo comes later. Accepted.
- EC-02-11: An Android phone cannot open a HEIC photo → `errors.UNSUPPORTED_FORMAT` (AC-02-40).
- EC-02-12: The person closes the app after step 1, with a photo saved → `/account` opens step 2 (AC-02-47).
- EC-02-13: The birth date or the gender was saved in another tab → `BIRTHDATE_LOCKED` or `GENDER_LOCKED` under the field; after a reload
  the saved value is shown. No extra test.
- EC-02-14: The person leaves step 1 while a photo is uploading → it may still be saved. Accepted.
- EC-02-15: To change one thing, a user goes through the steps before it → accepted for the MVP; each
  step takes one press.
- EC-02-16: The person presses the browser's own back button after saving a step → the step opens with
  the saved values (AC-02-55).
- EC-02-17: The person deletes a digit in the middle of the birth date and does not type another one → the
  date is unfinished, and **Continue** shows `fieldErrors.birthDate` (AC-02-33).

## 13. States
| Profile | `/account` shows |
|---|---|
| not complete | nothing; it sends to step 1 or 2 |
| complete | the profile and `account.edit` |

## 14. Out of scope
- Joining a breakfast (05-join-screens.md).
- Choosing a part of the photo, several photos, deleting the photo.
- Showing the profile to other users (matching spec).
- Terms and a privacy policy. They are needed before real users join.

## 15. Success metrics
- Primary: AC-02-54 passes.
- After launch: at least 60% of new accounts complete the profile within a day: users with
  `profile_completed` at most 24 hours after their first `code_verified`.
- Guardrail: signing in and out works as before.

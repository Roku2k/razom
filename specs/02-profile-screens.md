# 02 — Profile screens

**Status:** ready (v1)
**Depends on:** _core.md, 02-profile.md, 01-sign-in-screens.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.5.0 (`updateMe`, `uploadPhoto`, `getPhoto`, `logout`)
**Picture:** /specs/assets/02-profile-screens.png (approved by Valerii)
**FRS item:** F-02 (FR-02.1 to FR-02.6)
**Jira:** RAZ-21

IDs continue after those of 02-profile.md: criteria from AC-02-30, edge cases from EC-02-10.
Where the picture and this text differ, the text wins.

## 1. Goal
A new person completes a profile on their phone in a few minutes, sees what is still missing, and can
change the profile later.

## 2. User stories
- US-02-4: As a new person, I want three short steps, so that I don't give up.
- US-02-5: As a person without a good photo at hand, I want to add it later.
- US-02-6: As a user, I want to see my profile the way my group will see it.

## 3. Pages
| Address | What |
|---|---|
| `/<lang>/profile/about` | step 1 (section 5) |
| `/<lang>/profile/interests` | step 2 (section 6) |
| `/<lang>/profile/icebreakers` | step 3 (section 7) |
| `/<lang>/account` | the finished profile or what is missing (section 8); replaces "You're signed in" |

- **Who sees what** works as for `/account` in 01-sign-in-screens.md, section 4: an account sees the
  page, `UNAUTHORIZED` and `ACCOUNT_REMOVED` go to `/<lang>/sign-up`, and `SERVICE_UNAVAILABLE` shows
  only its text. The server fills in the saved values before showing the page.
- After a correct code (01-sign-in-screens.md, section 4) the app opens `/<lang>/profile/about` if the
  answer has `isNewUser` true, otherwise `/<lang>/account`.
- Every step can be opened at any time, also before the steps ahead of it.
- Tab titles: the `h1` of the page; on `/account` always `account.tabTitle`.

## 4. Rules for all three steps
- Top: back button, progress bar and `profile.step` ("1 of 3"). The language switch is only on
  `/account`. Back goes to the step before; from step 1 to `/account`. It saves nothing.
- The main button checks the values, saves with one `PATCH /me` and opens the next page. While it
  runs, the button shows `profile.saving` and a second press sends nothing.
- A first check happens in the browser with the same rules and texts as in 02-profile.md, 4.1. The
  code of these rules is shared, not written twice. With a wrong value nothing is sent.

| Answer of `PATCH /me` | What the person sees |
|---|---|
| 200 | the next page |
| 400 with `fields` | each text under its field |
| 409 `BIRTHDATE_LOCKED` or `EMAIL_LOCKED` | the error's text under that field |
| 401, 403 | the app opens `/<lang>/sign-up` |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` above the button |

- Changing a field removes its error. The first field with an error gets the focus.
- Every request sets `Accept-Language` as in 01-sign-in-screens.md, section 6. The error texts of
  `fields` are shown as they come; all others come from the message files by code.
- Profile data is never put in the page address or written with `console`.
- Every field has a visible label; errors have `role="alert"` and are linked to their field.
- After saving, the app opens the next page with a full page load, so that no old data is shown.
- Everything fits on a screen 360 px wide without scrolling sideways, and buttons, chips and links are
  at least 44 px high.

## 5. Step 1: about you
### 5.1 Fields
| Field | Details |
|---|---|
| First name | `autocomplete="given-name"` |
| Birth date | text field, number keyboard, `DD.MM.YYYY` in both languages. The app adds the dots while typing; only digits and dots are accepted. `profile.birthDateHint` below |
| Gender | two buttons, none chosen at first |
| Email | only for accounts that signed in with Telegram; email keyboard, `autocomplete="email"` |

- All of them are required. The photo is not: a person can continue without it.
- A saved birth date is shown, cannot be changed, and has `profile.birthDateLocked` below instead of
  the hint. It is not sent again.

### 5.2 Birth date check
When the birth date is not saved yet and all fields are right, **Continue** first opens a panel over
the page: `profile.checkTitle`, the date in words (`14 травня 1993`, `14 May 1993`), `profile.checkAge`,
`profile.checkText` and two buttons.
- `profile.checkYes` saves the step.
- `profile.checkNo`, the Escape key or a tap outside closes the panel, saves nothing and puts the
  focus in the birth date field.
- The panel is a dialog for screen readers, and the focus stays inside it.
- If saving fails, the panel closes and the error is shown on the page.

### 5.3 Photo
- The circle and the text next to it open the phone's photo picker (camera or gallery, images only).
- The chosen photo is prepared in the browser and sent at once with `PUT /me/photo`, without waiting
  for **Continue**.
- Preparing: the photo is opened by the browser itself, turned upright and drawn as JPEG with quality
  0.9. It is made smaller, never larger: the scale is the larger one of 1080 ÷ longer side and
  400 ÷ shorter side, at most 1. Examples: 4032 × 3024 → 1080 × 810; 4000 × 1000 → 1600 × 400;
  600 × 500 stays.
- The hidden data of the original, such as the location, therefore never leaves the phone.
- While it runs, the circle shows `profile.photoSending`, a new photo cannot be chosen, and **Continue**
  waits: it can be pressed only when the upload has ended.
- Success: the new photo in the circle, `profile.photoDone` and `profile.photoChange`.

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
birth date, gender and email in `sessionStorage` until the step is saved or the person signs out, and
fills them in again. If `sessionStorage` cannot be used, everything else still works.

## 6. Step 2: interests
- The five groups and 30 interests of 02-profile.md, section 7, in that order. Each interest is a
  button that can be on or off (`aria-pressed`).
- `profile.count` shows how many are chosen. With 7 chosen, the others cannot be pressed until one is
  taken off.
- **Continue** with fewer than 3 shows `fieldErrors.interests` above the button and sends nothing.
- The interests are sent in the order they were chosen.

## 7. Step 3: icebreakers
- `profile.jobLabel` with a field for at most 80 characters, and two cards, each with a question, a
  field for at most 120 characters and a counter such as `41 / 120`. No more can be typed; a longer
  pasted text is cut. Characters are counted as in 02-profile.md.
- The cards start with the saved answers in their order, and then with the first questions of
  02-profile.md, section 7, that are not on the other card.
- `profile.otherQuestion` shows the next question of that list, after the last one the first, and skips
  the one on the other card. The typed answer stays. The field shows an example,
  `icebreakerHints.<id>`.
- **Done** (`profile.done`) saves the job line and the cards that have an answer, and opens `/account`.
  A card without an answer is left out. Empty fields clear what was saved.
- `profile.skip` opens `/account` and saves nothing.

## 8. `/<lang>/account`
**Profile complete** (`profileComplete` is true): photo, first name and age (`Olena, 33`), the job line
if there is one, the interests in their saved order, each icebreaker question with its answer,
`account.asGroup`, the button `account.edit` → `/<lang>/profile/about`, and `account.signOut`.

**Not complete:** `account.almostTitle`, `account.almostText` and three rows, each with a mark that says
done or missing, also for screen readers (`account.rowDone`, `account.rowMissing`):

| Row | Done when |
|---|---|
| `account.rowAbout` | first name, birth date, gender and email are saved |
| `account.rowPhoto` | there is a photo |
| `account.rowInterests` | at least 3 interests are saved |

The button `account.finish` opens step 1 if one of the first two rows is missing, otherwise step 2.

- The age is calculated by the server, as in 02-profile.md, section 3.
- **Sign out** works as in 01-sign-in-screens.md, section 4.
- **Language:** if the saved `language` differs from the language of the page, the app sends
  `PATCH /me` with the page's language when `/account` opens. The person sees nothing of it, also if
  it fails. The page address always decides which language is shown.

## 9. Small fix in 02-profile.md
Today a control character, such as U+0000, in a text gives 503 instead of 400. New rule in 4.1:
"tidied" also removes control characters (Unicode category Cc) that are not whitespace, and lone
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
| `profile.photoAlt` | Ваше фото | Your photo |
| `profile.firstName` | Ім'я | First name |
| `profile.firstNamePlaceholder` | Як до вас звертатися? | What should we call you? |
| `profile.birthDate` | Дата народження | Birth date |
| `profile.birthDatePlaceholder` | ДД.ММ.РРРР | DD.MM.YYYY |
| `profile.birthDateHint` | Razom для людей 20–45 років | Razom is for people aged 20–45 |
| `profile.birthDateLocked` | Дату народження змінити не можна. | The birth date can't be changed. |
| `profile.gender` | Стать | Gender |
| `profile.female` | Жінка | Woman |
| `profile.male` | Чоловік | Man |
| `profile.email` | Пошта для нагадувань | Email for reminders |
| `profile.continue` | Продовжити | Continue |
| `profile.saving` | Зберігаємо… | Saving… |
| `profile.back` | Назад | Back |
| `profile.checkTitle` | Перевірте дату народження | Check your birth date |
| `profile.checkAge` | Вам {age} рік / роки / років (the right form for the number: 21 рік, 33 роки, 25 років) | You're {age} |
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
| `account.almostTitle` | Майже готово | Almost done |
| `account.almostText` | Завершіть профіль, щоб приєднатися до сніданку. | Finish your profile to join a breakfast. |
| `account.rowAbout` | Про вас | About you |
| `account.rowPhoto` | Фото | Photo |
| `account.rowInterests` | Інтереси | Interests |
| `account.rowDone` | готово | done |
| `account.rowMissing` | ще немає | missing |
| `account.finish` | Завершити профіль | Finish profile |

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
  opens `/<lang>/account`.
- AC-02-32 (test): Step 1 shows the saved values. The email field is there for a Telegram account and
  not for an email account. A saved birth date is shown, cannot be changed and is not sent.
- AC-02-33 (test): Typing `14051993` shows `14.05.1993`, letters are ignored, and deleting works past a
  dot. `PATCH` gets `1993-05-14`.
- AC-02-34 (test): With the clock at 27 December 2026: an empty form shows the four texts for an account
  with Telegram and sends nothing; `31.02.1993` and `14.05` show `fieldErrors.birthDate`; `28.12.2006`
  shows `fieldErrors.age`; the first wrong field gets the focus.
- AC-02-35 (test): With right values, **Continue** opens the panel with the date in words and the age,
  and sends nothing yet. `checkYes` sends one `PATCH` with exactly the four fields and opens step 2.
  `checkNo` and Escape close it, send nothing and put the focus in the birth date field. The age 21,
  33 and 25 gives `21 рік`, `33 роки`, `25 років`.
- AC-02-36 (test): With a saved birth date there is no panel. Without a photo, step 1 can be saved.
- AC-02-37 (test, one case per row): The answers in the table of section 4 show what it says, on all
  three steps. While saving, a second press sends nothing.
- AC-02-38 (test): The size function gives the three examples of 5.3, and 3024 × 4032 → 810 × 1080.
- AC-02-39 (test): Choosing a photo sends one JPEG in the field `photo`. While it runs, the text is
  shown and **Continue** cannot be pressed. After 200 the new address is shown in the circle.
- AC-02-40 (test, one case per row): The situations in the table of 5.3 show what it says. The old photo
  stays, and the same file can be chosen again.
- AC-02-41 (test): After a reload, the typed values of step 1 are there again. They are deleted after
  saving and after signing out. With `sessionStorage` throwing on every use, step 1 still works.
- AC-02-42 (test): Step 2 shows 30 interests in five groups with the saved ones on. The 8th cannot be
  chosen. With 2, the error is shown and nothing is sent. `PATCH` has them in the order chosen.
- AC-02-43 (test): Step 3 starts with the saved answers, or with `ideal_saturday` and `ask_me`.
  `otherQuestion` never shows the question of the other card, goes from the last to the first, and
  keeps the answer.
- AC-02-44 (test): A job line of 80 and an answer of 120 characters fit, also with emoji; the next
  character is not accepted, and a longer pasted text is cut. The counter is right.
- AC-02-45 (test): **Done** sends the job line and only the cards with an answer; with everything empty it
  sends `null` and `[]`. **Skip** sends nothing. Both open `/account`.
- AC-02-46 (test): `/account` shows a complete profile as in section 8, without the job line and
  icebreakers if there are none. Phone, email and birth date are not in the page.
- AC-02-47 (test): `/account` shows the three rows with the right marks for: nothing saved, only step 1
  without a photo, everything but the photo, and everything but the interests. The button opens the
  right step.
- AC-02-48 (test): Opening `/en/account` with the saved language `uk` sends one `PATCH` with
  `{"language": "en"}`; with `en` saved, nothing. If it fails, the page stays as it is.
- AC-02-49 (test): Back goes to the step before, and from step 1 to `/account`, without a request.
- AC-02-50 (test): Every field is found by its label, each error is linked to its field, chips have
  `aria-pressed`, and the panel has `role="dialog"` with its title as the name.
- AC-02-51 (test): A name, job line or answer with `<b>x</b>` is shown as text, never as HTML.
- AC-02-52 (test): U+0000 in the job line or an answer is removed and the rest is saved. A lone surrogate
  too. In an email it gives 400 `INVALID_EMAIL`, in `PATCH /me` and in `/auth/code`.
- AC-02-53 (manual): At 360 and 390 px wide, in both languages: (a) the elements and their order as in
  the picture, (b) the colors, (c) no sideways scrolling, (d) the panel fits on the screen.
- AC-02-54 (manual): Valerii fills in his whole profile on his phone on dev, with one photo from the
  camera and one from the gallery, sees it on `/account`, changes the interests and signs out.

## 12. Edge cases
- EC-02-10: The face is not in the middle of the photo → it may be cut in the circle. Choosing a part of
  the photo comes later. Accepted.
- EC-02-11: An Android phone cannot open a HEIC photo → `errors.UNSUPPORTED_FORMAT` (AC-02-40).
- EC-02-12: The person closes the app after step 1 → `/account` shows what is missing (AC-02-47).
- EC-02-13: The birth date was saved in another tab → `BIRTHDATE_LOCKED` under the field; after a reload
  the saved date is shown. No extra test.
- EC-02-14: The person leaves step 1 while a photo is uploading → it may still be saved. Accepted.
- EC-02-15: To change one thing, a user goes through the steps before it → accepted for the MVP; each
  step takes one press.

## 13. States
| Profile | `/account` shows |
|---|---|
| not complete | the three rows and `account.finish` |
| complete | the profile and `account.edit` |

## 14. Out of scope
- Joining a breakfast; it gets its own page later.
- Choosing a part of the photo, several photos, deleting the photo.
- Showing the profile to other users (matching spec).
- Terms and a privacy policy. They are needed before real users join.

## 15. Success metrics
- Primary: AC-02-54 passes.
- After launch: at least 60% of new accounts complete the profile within a day, measured by
  `code_verified` and `profile_completed`.
- Guardrail: signing in and out works as before.

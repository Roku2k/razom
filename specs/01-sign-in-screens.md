# 01 — Sign-in screens

**Status:** ready (v1)
**Depends on:** _core.md, 01-sign-in.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.4.0 (`requestCode`, `verifyCode`, `logout`)
**Picture:** /specs/assets/01-sign-in-screens.png (approved by Valerii)
**FRS item:** F-01 (FR-01.1 to FR-01.6)
**Jira:** RAZ-18

IDs continue after those of 01-sign-in.md: criteria from AC-01-30, edge cases from EC-01-10.

Where the picture and this text differ, the text wins. For example, the picture shows a phone number
typed with spaces, but the app itself adds none.

## 1. Goal
A person can sign up or sign in on their phone, with a code from Telegram or by email, stay
signed in for 30 days and sign out.

## 2. User stories
- US-01-4: As a new person, I want to get in with my phone number and a code.
- US-01-5: As a person without Telegram, I want to switch to email at any point.
- US-01-6: As a person who mistyped the number, I want to go back and correct it.
- US-01-7: As a person who signed in before, I want to stay signed in.

## 3. Staying signed in
The browser keeps the token in a cookie that page scripts cannot read. This changes the API of
01-sign-in.md:

- `/verify` with 200 also sets the cookie `razom_session` to the access token: `HttpOnly`,
  `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000`. The JSON answer stays the same.
- The function of section 4.4 there uses the `Authorization` header if the request has one, right
  or wrong. Otherwise it uses the cookie, with the same rule for the token (43 characters).
- `/logout` accepts both in the same way. With 204 and 401 it also deletes the cookie, by
  setting it empty with `Max-Age=0` and the same other properties; with 503 it does not.
- The screens never save the token or show it, and ignore `accessToken` in the answer.

## 4. Pages
| Address | Who | What |
|---|---|---|
| `/<lang>/sign-up` | everyone | the steps of section 5; replaces the "coming soon" page |
| `/<lang>/account` | signed in | the profile; see 02-profile-screens.md, section 8. It has the button `account.signOut` |

- **Who sees what:** the server decides before showing the page, with the function of 01-sign-in.md 4.4:

| The function gives | `/sign-up` | `/account` |
|---|---|---|
| the account | sends to `/<lang>/home` (05-join-screens.md) | shows the page; an unfinished profile goes to a step (02-profile-screens.md, section 8) |
| `UNAUTHORIZED` or `ACCOUNT_REMOVED` | shows the steps | sends to `/<lang>/sign-up` |
| `SERVICE_UNAVAILABLE` | shows the steps | shows only `errors.SERVICE_UNAVAILABLE` |

- A removed person can therefore never be sent back and forth. The old cookie stays until the next
  sign-in or sign-out; it opens nothing.
- After a correct code the app opens `/<lang>/profile/about` for new people and `/<lang>/home` for
  returning people (05-join-screens.md, section 3.1).
- **Sign out** calls `/logout`; while it runs, the button cannot be pressed. With 204 or 401 it opens `/<lang>`. Otherwise it shows
  `errors.SERVICE_UNAVAILABLE` above the button.
- `/sign-up` and `/account` use the page frame of spec 14. Only `/account` has the language switch, also in the 503 case
  (14-languages.md, section 3.2). Both have their own tab title:
  `signIn.tabTitle` and `account.tabTitle`, also in the 503 case.

- `SameSite=Lax` keeps other sites from using the cookie for `POST`, `PATCH`, `PUT` and `DELETE`.
  So no `GET` address may ever change data.

## 5. Steps on `/<lang>/sign-up`
The address in the browser stays the same for all steps. The look is in the picture.

### 5.1 Phone (first step) and email
- Back button (`signIn.back`) → the home page.
- The bottom link switches between phone and email. What was typed in the other one is kept.
- The phone field starts with `+380 ` and shows what the person types; the app adds no spaces.
  `+380 ` is ordinary text: it can be changed or deleted, so a foreign number can be typed. An emptied
  field stays empty, without a placeholder. The keyboard is the phone keyboard; for email, the email
  keyboard. The browser may fill both in (`autocomplete` `tel` and `email`).
- **Send code**, or the Enter key, first cleans the value. An email only loses the whitespace around
  it and becomes lower case. In a phone number:
  1. all whitespace, `-`, `(` and `)` are removed;
  2. then the first line of this table that fits the whole value is used, once. "9 digits" means
     exactly 9, with nothing after them.

| The value | Becomes | Example |
|---|---|---|
| starts with `+380+` | without the first `+380` | `+380+380501234567` → `+380501234567` |
| `+380380` and 9 digits | without the first `380` | `+380380501234567` → `+380501234567` |
| `+3800` and 9 digits | without that `0` | `+3800501234567` → `+380501234567` |
| `0` and 9 digits | `+38` in front | `0501234567` → `+380501234567` |
| `380` and 9 digits | `+` in front | `380501234567` → `+380501234567` |
| starts with `00` | `+` instead of `00` | `00447700900123` → `+447700900123` |

- If no line fits, the number stays as it is. Only one line is ever used.
- Then the app checks the format of spec 01, section 3. A number that starts with `+380` must also
  have exactly 9 digits after it. So `+0044…` and `+380` with 8 or 10 digits show
  `errors.INVALID_PHONE`. A wrong or empty value shows `errors.INVALID_PHONE` or
  `errors.INVALID_EMAIL` under the field, and nothing is requested.
- While the request runs, the button shows `signIn.sending` and cannot be pressed.

| Answer of `/code` | What the person sees |
|---|---|
| 200 | the code step |
| 400 | the error's text under the field: `INVALID_PHONE`, `INVALID_EMAIL` or `VALIDATION_ERROR` |
| 422 `NO_TELEGRAM` | the yellow card: `signIn.noTelegramTitle`, `signIn.noTelegramText` and the button `signIn.toEmailShort`, which switches to email |
| 429 `TOO_MANY_REQUESTS` | `signIn.wait` with a countdown from `retryAfter` under the field; **Send code** cannot be pressed until it ends or the value is edited |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` under the field |

- Editing the value or switching the flow removes the error, the card and the countdown. If a limit
  for the whole network is still on, the next press simply gets 429 again.
- When the countdown ends, its text disappears and **Send code** works again.
- If the person asks for a code for the same phone or email as the last sent code, and its waiting
  time is not over, the app returns to the code step without a new request.

### 5.2 Code
- Heading `signIn.codeTitle`, with the Telegram or the envelope icon of the flow.
- Text: `signIn.codeTextTelegram` or `signIn.codeTextEmail` with the cleaned phone or email. A number with
  `+380` is shown as `+380 50 123 45 67`, others as they are. It never breaks over two lines.
- One text field that looks like four boxes. It accepts only digits, at most 4, and has a number
  keyboard and `autocomplete="one-time-code"`. From a pasted text the first 4 digits
  are kept: `48 17 5` becomes `4817`.
- **Continue**, or the Enter key, works when there are 4 digits. The code is not sent by itself, because
  attempts are limited. While the request runs, the button shows
  `signIn.checking`, the field cannot be changed and a second press sends nothing.
- Under the boxes: `signIn.wait` with a countdown from `resendAfter` seconds after the code was
  sent. When it ends, the link `signIn.resend` appears instead, also under an error. In picture 4 the
  countdown has already ended.
- **Send a new code** requests a code for the same phone or email. With 200 the field is emptied,
  the countdown starts again, and `signIn.resent` is shown until the person types. With 429 the
  countdown starts from `retryAfter`. Any other answer shows its text (`errors.*`, also for
  `NO_TELEGRAM`) in the place of the code error, and changes nothing else.
- Nothing changes by itself when the code is 2 minutes old: the field stays usable, **Continue**
  sends, and the answer is `CODE_EXPIRED`.
- The back button and the bottom link `signIn.changePhone` or `signIn.changeEmail` do the same:
  they return to 5.1 with the value still in the field.

| Answer of `/verify` | What the person sees |
|---|---|
| 200 | the page of section 4: step 1 of the profile for a new person, otherwise `/<lang>/home` |
| 400 `INVALID_CODE` | `signIn.wrongCode` with `attemptsLeft`, red boxes. The digits stay, all selected, with the focus in the field. The first change removes the error and the red color: a typed or pasted digit replaces them all, Backspace deletes them all. Tapping the boxes changes nothing |
| 410 `CODE_EXPIRED`, 429 `TOO_MANY_ATTEMPTS`, 403 `ACCOUNT_REMOVED` | the error's text. The field is emptied, and the field and **Continue** cannot be used until a new code is sent |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE`. The digits stay, and the person can press **Continue** again |

### 5.3 Coming back to the page
Many people leave the browser to read the code in Telegram, and the phone may reload the page.

- The app saves in `sessionStorage`: the current step, both typed values, and for the last sent
  code its phone or email, the time it was sent and the end of the waiting time, and, if the field is locked,
  the error code that locked it (`CODE_EXPIRED`, `TOO_MANY_ATTEMPTS` or `ACCOUNT_REMOVED`). Never
  the code digits.
- When the code step opens without a new request (after a reload or from 5.1), the field is empty
  and `signIn.resent` is not shown. The countdown continues from the saved time, or the link is
  there if it has ended. A locked field is still locked and shows the text of its error again. Other
  errors are gone.
- An abandoned flow stays in this tab's `sessionStorage` until the tab is closed. Accepted.
- When the page opens, it opens the saved step, also when the last code belongs to the other flow. If the last code was sent more than 10 minutes
  ago and the saved step is the code step, it opens the step where that code was requested, phone or email, with the values filled in. Between 2 and 10 minutes the code itself has expired, but
  the person sees where they were and can ask for a new one.
- Everything is deleted after a successful sign-in.
- If `sessionStorage` cannot be used, everything else still works.

## 6. Rules for all steps
- Error texts come from the message files by the error's code, not from the API's `message`. (The
  profile steps also use the API's texts in `fields`; see 02-profile-screens.md.)
- Every request, also `/verify` and `/logout`, sets `Accept-Language` to exactly `uk` or `en`, the language of the page.
- A countdown looks like `0:45`, or `1:05:00` from one hour. It is calculated from the clock, so
  it stays right after the phone was locked.
- Phone, email, code and token are never put in the page address or written with `console`.
- The icons are decoration (`aria-hidden`), because the text next to them says the same.
- If the page is reloaded or left while a request runs, its answer is not shown; 5.3 applies.
- Every field has a visible label. Errors and `signIn.resent` are announced to screen readers, and
  an error is linked to its field. When a step opens, the keyboard focus moves to its field.
- New colors in `globals.css`: `--sun-tint` `#FFF1C7` (icon and card), `--field-border` `#8A919C`,
  `--danger` `#B42318` (error text and boxes).
- Everything fits on a screen 360 px wide without scrolling sideways.

## 7. Texts
`signUp.soonTitle` and `signUp.soonText` are deleted. `errors.*` exist already.

| Key | Ukrainian | English |
|---|---|---|
| `signIn.tabTitle` | Вхід у Razom | Sign in to Razom |
| `signIn.back` | Назад | Back |
| `signIn.phoneTitle` | Вхід через Telegram | Sign in with Telegram |
| `signIn.phoneText` | Ми надішлемо код у ваш Telegram. Пароль не потрібен. | We'll send a code to your Telegram. No password needed. |
| `signIn.phoneLabel` | Номер телефону | Phone number |
| `signIn.emailTitle` | Вхід через пошту | Sign in by email |
| `signIn.emailText` | Ми надішлемо код на вашу пошту. Пароль не потрібен. | We'll send a code to your email. No password needed. |
| `signIn.emailLabel` | Електронна пошта | Email |
| `signIn.emailPlaceholder` | name@example.com | name@example.com |
| `signIn.send` | Надіслати код | Send code |
| `signIn.sending` | Надсилаємо… | Sending… |
| `signIn.toEmail` | Немає Telegram? Увійти через пошту | No Telegram? Sign in by email |
| `signIn.toPhone` | Є Telegram? Увійти за номером | Have Telegram? Sign in with your number |
| `signIn.noTelegramTitle` | Цей номер не зареєстрований у Telegram. | This number has no Telegram account. |
| `signIn.noTelegramText` | Перевірте номер або отримайте код на пошту. | Check the number or get a code by email. |
| `signIn.toEmailShort` | Увійти через пошту | Sign in by email |
| `signIn.codeTitle` | Введіть код | Enter the code |
| `signIn.codeTextTelegram` | Ми надіслали його в Telegram на номер {address}. Код діє 2 хвилини. | We sent it on Telegram to {address}. The code is valid for 2 minutes. |
| `signIn.codeTextEmail` | Ми надіслали його на {address}. Код діє 2 хвилини. | We sent it to {address}. The code is valid for 2 minutes. |
| `signIn.codeLabel` | Код із 4 цифр | 4-digit code |
| `signIn.continue` | Продовжити | Continue |
| `signIn.checking` | Перевіряємо… | Checking… |
| `signIn.wait` | Новий код можна запросити через {time} | You can request a new code in {time} |
| `signIn.resend` | Надіслати новий код | Send a new code |
| `signIn.resent` | Новий код надіслано. | A new code has been sent. |
| `signIn.wrongCode` | Неправильний код. Залишилося спроб: {count}. | The code is incorrect. Attempts left: {count}. |
| `signIn.changePhone` | Змінити номер | Change number |
| `signIn.changeEmail` | Змінити пошту | Change email |
| `account.signOut` | Вийти | Sign out |

## 8. Acceptance criteria
Screen tests use `jsdom`, `@testing-library/react` and `@testing-library/user-event` (new
development dependencies), a fake `fetch` and a fake clock. Other test files stay on `node`.

- AC-01-30 (test): `/verify` with 200 sets the cookie of section 3 with exactly these properties;
  other answers set none. `/logout` deletes it with 204 and 401 and not with 503.
- AC-01-31 (test): No header and a valid cookie → the account. A wrong header and a valid cookie,
  no header and a wrong cookie, or neither → `UNAUTHORIZED`.
- AC-01-32 (test): Every cell of the "who sees what" table in section 4 happens as
  described, in both languages, with one case for `ACCOUNT_REMOVED`. Both pages have their tab titles.
  `/account` has the language switch, `/sign-up` does not.
- AC-01-33 (test): The page opens on the phone step. Switching to email and back keeps both typed
  values.
- AC-01-34 (test): Each example in the table of 5.1, ` 050 123-45-67` and `+380 (50) 123 45 67`
  request a code for the right number. `+380 `, `+38050123456`, an empty phone and an empty email show their error,
  and nothing is requested. ` Anna-K@Example.com ` requests a code for `anna-k@example.com`.
- AC-01-35 (test): A code request sends only `phone` or only `email`, and `Accept-Language` equal
  to the page language. While it runs, the button shows `signIn.sending` and a second press sends
  nothing.
- AC-01-36 (test, one case per row): Each answer in the table of 5.1 shows what the table says. When
  the countdown of a 429 ends, the button works again without editing. The button on the
  yellow card opens the email step. Editing removes the error, the card and the countdown.
- AC-01-37 (test): Given a code was sent 30 seconds ago and the person went back, when they press
  **Send code** for the same number, written with other spaces, then the code step opens without a request, with 0:30 left.
  For another number a request is sent.
- AC-01-38 (test): The code field keeps only digits, at most 4, also when pasting `48 17 5`.
  **Continue** works only with 4 digits, and typing the 4th digit sends nothing.
- AC-01-39 (test, one case per row): Each answer in the table of 5.2 shows what the table says. After `INVALID_CODE`,
  typing one digit leaves only that digit, pasting `1234` leaves `1234`, and Backspace leaves an
  empty field; each removes the error. Two quick presses on **Continue** send one request.
- AC-01-40 (test): The countdown shows 0:45 after 15 seconds. After 60 seconds the link appears.
  A new code empties the field, restarts the countdown and shows `signIn.resent`. A 429 of
  `/code` with `retryAfter` 3900 shows 1:05:00.
- AC-01-41 (test): Back and `signIn.changePhone` return to the phone step with the number still in
  the field.
- AC-01-42 (test): Given a code sent at 0 seconds and a reload at 20 seconds, then the code step
  opens with the same number and 0:40. With a reload at exactly 10 minutes the code step opens; at
  10 minutes and 1 second the phone step, with the number filled in. Given a field locked by each of the
  three errors, then after a reload it is empty and locked, and shows the same error text; a new code
  unlocks it. The saved data never has the code digits or the token, and is empty after
  signing in.
- AC-01-43 (test): With `sessionStorage` throwing on every use, a full sign-in still works.
- AC-01-44 (test): **Sign out** opens `/<lang>` with 204 and 401, and shows the error with 503 and
  with no connection.
- AC-01-45 (test): Each field is found by its label. An error has `role="alert"` and its id is in
  the field's `aria-describedby`; `signIn.resent` has `role="status"`. After each change of step the
  field has the focus. The fields have the `autocomplete`, `type` or `inputmode` of section 5.
- AC-01-48 (test): The code step shows `+380501234567` as `+380 50 123 45 67` and `+447700900123`
  unchanged, in an element that does not wrap, and an email in lower case.
- AC-01-49 (test): `/verify` and `/logout` are called with `Accept-Language` equal to the page
  language. During a full sign-in the page address does not change until the next page opens,
  and no call of `console.log`, `info`, `warn` or `error` contains the phone, email, code or token.
- AC-01-50 (test): `globals.css` has the three new colors with these values.
- AC-01-46 (manual): At 360 and 390 px wide, in both languages, each step is checked for:
  (a) the same elements in the same order as in the picture, (b) the right icon, (c) the yellow card
  and the red boxes in the colors of section 6, (d) no sideways scrolling, (e) buttons and links at
  least 44 px high.
- AC-01-47 (manual, together with AC-01-29): Valerii signs in on dev with a real code from
  Telegram and one by email, closes the browser, comes back still signed in, and signs out.

## 9. Edge cases
- EC-01-10: Two tabs are open → each has its own steps. A newer code from one tab makes the older
  one wrong in the other. Accepted.
- EC-01-11: The person presses the browser's own back button at the code step → it leaves the page;
  coming back continues at the code step (5.3). No extra test.
- EC-01-12: Cookies are blocked → after a correct code `/<lang>/home` sends the person back to
  the first step. Accepted.
- EC-01-13: The app closes while `/verify` runs → the code may be used up, and the person sees
  `CODE_EXPIRED` and asks for a new one. Accepted.

- EC-01-14: `/code` takes more than 20 seconds, but the code arrives → the person sees the general
  error, and a new press gets a countdown of up to 60 seconds. Accepted; the server gives up on a
  service after 10 seconds, so this is rare.
- EC-01-15: The session ends while the account page is open → **Sign out** gets 401 and opens the
  home page (AC-01-44).
- EC-01-17: The person signs in in one tab while another tab shows the steps → that tab changes only
  after a reload. Accepted.
- EC-01-18: On a developer's computer without https, Safari does not keep the `Secure` cookie. Use
  Chrome or Firefox there.
- EC-01-16: The clock of the phone is changed → a countdown may be wrong, but the server still
  decides. Accepted.

## 10. States
| Step | Goes to |
|---|---|
| Phone | email (link or card), code (200 or a code still waiting), home (back) |
| Email | phone (link), code (200 or a code still waiting), home (back) |
| Code | phone or email (back or link), step 1 of the profile or `/<lang>/home` (200) |

## 11. Out of scope
- Profile screens (02-profile-screens.md) and the signed-in home page.
- Changing the number or email of an existing account (FR-01.6).
- Terms and a privacy policy. They are needed before real users join.
- Production: there is no database and there are no keys yet, so sending a code there would show
  the general error. This version goes to `main` only after they are set up.

## 12. Success metrics
- Primary: AC-01-47 passes in both flows.
- After launch: as in 01-sign-in.md, section 13.
- Guardrail: the home page works as before and stays static.

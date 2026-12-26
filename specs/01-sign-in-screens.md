# 01 — Sign-in screens

**Status:** ready (v1)
**Depends on:** _core.md, 01-sign-in.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.4.0 (`requestCode`, `verifyCode`, `logout`)
**Picture:** /specs/assets/01-sign-in-screens.png (approved by Valerii)
**FRS item:** F-01 (FR-01.1 to FR-01.6)
**Jira:** RAZ-18

IDs continue after those of 01-sign-in.md: criteria from AC-01-30, edge cases from EC-01-10.

## 1. Goal
A person can sign up or sign in on their phone, with a code from Telegram or by email, stay
signed in for 30 days and sign out.

## 2. User stories
- US-01-4: As a new person, I want to get in with my phone number and a code.
- US-01-5: As a person without Telegram, I want to switch to email at any point.
- US-01-6: As a person who mistyped the number, I want to go back and correct it.
- US-01-7: As a returning user, I want to stay signed in.

## 3. Staying signed in
The browser keeps the token in a cookie that page scripts cannot read. This changes the API of
01-sign-in.md:

- `/verify` with 200 also sets the cookie `razom_session` to the access token: `HttpOnly`,
  `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000`. The JSON answer stays the same.
- The function of section 4.4 there uses the `Authorization` header if the request has one, right
  or wrong. Otherwise it uses the cookie, with the same rule for the token (43 characters).
- `/logout` accepts both in the same way. With 204 and 401 it also deletes the cookie; with 503 it
  does not.
- The screens never save the token or show it, and ignore `accessToken` in the answer.

## 4. Pages
| Address | Who | What |
|---|---|---|
| `/<lang>/sign-up` | everyone | the steps of section 5; replaces the "coming soon" page |
| `/<lang>/account` | signed in | `account.title` as the `h1`, `account.text` and the button `account.signOut` |

- A signed-in person who opens `/<lang>/sign-up` is sent to `/<lang>/account`. A person who is not
  signed in, or was removed, and opens `/<lang>/account` is sent to `/<lang>/sign-up`. The server
  decides this before showing the page.
- If the server cannot check (503), `/sign-up` shows the first step, and `/account` shows
  `errors.SERVICE_UNAVAILABLE` instead of its title, text and button.
- After a correct code the app opens `/<lang>/account`, for new and returning people. The profile
  screens (RAZ-21) replace this page.
- **Sign out** calls `/logout`. With 204 or 401 it opens `/<lang>`. Otherwise it shows
  `errors.SERVICE_UNAVAILABLE` above the button.
- Both pages use the page frame of spec 14 with the language switch, and have their own tab title:
  `signIn.tabTitle` and `account.title`.

## 5. Steps on `/<lang>/sign-up`
The address in the browser stays the same for all steps. The look is in the picture.

### 5.1 Phone (first step) and email
- Back button (`signIn.back`) → the home page.
- The bottom link switches between phone and email. What was typed in the other one is kept.
- The phone field starts with `+380 `. The keyboard is the phone keyboard; for email, the email
  keyboard. The browser may fill both in (`autocomplete` `tel` and `email`).
- **Send code** first cleans the value:
  1. remove spaces, `-`, `(` and `)`;
  2. for a phone, use the first line of this table that fits, once:

| The value | Becomes | Example |
|---|---|---|
| starts with `+380+` | without the first `+380` | `+380+380501234567` → `+380501234567` |
| `+380380` and 9 digits | without the first `380` | `+380380501234567` → `+380501234567` |
| `+3800` and 9 digits | without that `0` | `+3800501234567` → `+380501234567` |
| `0` and 9 digits | `+38` in front | `0501234567` → `+380501234567` |
| `380` and 9 digits | `+` in front | `380501234567` → `+380501234567` |
| starts with `00` | `+` instead of `00` | `00447700900123` → `+447700900123` |

- Then the app checks the format of spec 01, section 3. A number that starts with `+380` must also
  have exactly 9 digits after it. A wrong or empty value shows `errors.INVALID_PHONE` or
  `errors.INVALID_EMAIL` under the field, and nothing is requested.
- While the request runs, the button shows `signIn.sending` and cannot be pressed.

| Answer of `/code` | What the person sees |
|---|---|
| 200 | the code step |
| 400 | the error's text under the field: `INVALID_PHONE`, `INVALID_EMAIL` or `VALIDATION_ERROR` |
| 422 `NO_TELEGRAM` | the yellow card: `signIn.noTelegramTitle`, `signIn.noTelegramText` and the button `signIn.toEmailShort`, which switches to email |
| 429 `TOO_MANY_REQUESTS` | `signIn.wait` with a countdown from `retryAfter` under the field; **Send code** cannot be pressed until it ends |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE` under the field |

- Editing the value removes the error, the card and the countdown.
- If the person asks for a code for the same phone or email as the last sent code, and its waiting
  time is not over, the app returns to the code step without a new request.

### 5.2 Code
- Text: `signIn.codeTextTelegram` or `signIn.codeTextEmail` with the phone or email. A number with
  `+380` is shown as `+380 50 123 45 67`, others as they are. It never breaks over two lines.
- One text field that looks like four boxes. It accepts only digits, at most 4, and has a number
  keyboard and `autocomplete="one-time-code"`. A pasted text such as `48 17` becomes `4817`.
- **Continue** can be pressed when there are 4 digits. The code is not sent by itself, because
  attempts are limited. While the request runs, the button shows `signIn.checking`.
- Under the boxes: `signIn.wait` with a countdown from `resendAfter` seconds after the code was
  sent. When it ends, the link `signIn.resend` appears instead.
- **Send a new code** requests a code for the same phone or email. With 200 the field is emptied,
  the countdown starts again, and `signIn.resent` is shown until the person types. With 429 the
  countdown starts from `retryAfter`. Other answers show their text as an error.
- The back button and the bottom link `signIn.changePhone` or `signIn.changeEmail` do the same:
  they return to 5.1 with the value still in the field.

| Answer of `/verify` | What the person sees |
|---|---|
| 200 | the account page |
| 400 `INVALID_CODE` | `signIn.wrongCode` with `attemptsLeft`, red boxes. The digits stay; the next typed digit replaces them all and removes the error |
| 410 `CODE_EXPIRED`, 429 `TOO_MANY_ATTEMPTS`, 403 `ACCOUNT_REMOVED` | the error's text. The field is emptied, and the field and **Continue** cannot be used until a new code is sent |
| anything else, no connection or no answer in 20 seconds | `errors.SERVICE_UNAVAILABLE`. The digits stay, and the person can press **Continue** again |

### 5.3 Coming back to the page
Many people leave the browser to read the code in Telegram, and the phone may reload the page.
The language switch reloads it too.

- The app saves in `sessionStorage`: the current step, both typed values, and for the last sent
  code its phone or email, the time it was sent and the end of the waiting time. Never the code
  digits.
- When the page opens, it continues from there. If the last code was sent more than 10 minutes
  ago, it opens the phone or email step with the values filled in.
- Everything is deleted after a successful sign-in.
- If `sessionStorage` cannot be used, everything else still works.

## 6. Rules for all steps
- Error texts come from the message files by the error's code, not from the API's `message`.
- Every request sets `Accept-Language` to exactly `uk` or `en`, the language of the page.
- A countdown looks like `0:45`, or `1:05:00` from one hour. It is calculated from the clock, so
  it stays right after the phone was locked.
- Phone, email and code are never put in the page address or in the browser's log.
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
| `account.title` | Ви увійшли | You're signed in |
| `account.text` | Профіль скоро з'явиться. | Your profile is coming soon. |
| `account.signOut` | Вийти | Sign out |

## 8. Acceptance criteria
Screen tests use `jsdom`, `@testing-library/react` and `@testing-library/user-event` (new
development dependencies), a fake `fetch` and a fake clock. Other test files stay on `node`.

- AC-01-30 (test): `/verify` with 200 sets the cookie of section 3 with exactly these properties;
  other answers set none. `/logout` deletes it with 204 and 401 and not with 503.
- AC-01-31 (test): The signed-in check accepts a valid cookie without the header. With a wrong
  header and a valid cookie it gives `UNAUTHORIZED`; with a wrong cookie too.
- AC-01-32 (test): Each redirect and each 503 case of section 4 happens as described, in both
  languages.
- AC-01-33 (test): The page opens on the phone step. Switching to email and back keeps both typed
  values.
- AC-01-34 (test): Each example in the table of 5.1, ` 050 123-45-67` and `+380 (50) 123 45 67`
  request a code for the right number. `+380 `, `+38050123456` and an empty email show their error,
  and nothing is requested.
- AC-01-35 (test): A code request sends only `phone` or only `email`, and `Accept-Language` equal
  to the page language. While it runs, the button shows `signIn.sending` and a second press sends
  nothing.
- AC-01-36 (test): Each answer in the table of 5.1 shows what the table says. The button on the
  yellow card opens the email step. Editing removes the error, the card and the countdown.
- AC-01-37 (test): Given a code was sent 30 seconds ago and the person went back, when they press
  **Send code** for the same number, then the code step opens without a request, with 0:30 left.
  For another number a request is sent.
- AC-01-38 (test): The code field keeps only digits, at most 4, also when pasting `48 17 5`.
  **Continue** works only with 4 digits, and typing the 4th digit sends nothing.
- AC-01-39 (test): Each answer in the table of 5.2 shows what the table says. After `INVALID_CODE`,
  typing one digit leaves only that digit.
- AC-01-40 (test): The countdown shows 0:45 after 15 seconds. After 60 seconds the link appears.
  A new code empties the field, restarts the countdown and shows `signIn.resent`. A 429 with
  `retryAfter` 3900 shows 1:05:00.
- AC-01-41 (test): Back and `signIn.changePhone` return to the phone step with the number still in
  the field.
- AC-01-42 (test): After a reload at the code step, the code step opens with the same number and
  the right time left. After 10 minutes and 1 second, the phone step opens with the number filled
  in. The saved data never has the code digits, and is empty after signing in.
- AC-01-43 (test): With `sessionStorage` throwing on every use, a full sign-in still works.
- AC-01-44 (test): **Sign out** opens `/<lang>` with 204 and 401, and shows the error with 503 and
  with no connection.
- AC-01-45 (test): Every field has a label, an error is linked to its field and announced, and the
  focus is in the field when a step opens.
- AC-01-46 (manual): On a phone 360 to 390 px wide, all steps match the picture in both languages.
- AC-01-47 (manual, together with AC-01-29): Valerii signs in on dev with a real code from
  Telegram and one by email, closes the browser, comes back still signed in, and signs out.

## 9. Edge cases
- EC-01-10: Two tabs are open → each has its own steps. A newer code from one tab makes the older
  one wrong in the other. Accepted.
- EC-01-11: The person presses the browser's own back button at the code step → it leaves the page;
  coming back continues at the code step (5.3). No extra test.
- EC-01-12: Cookies are blocked → after a correct code the account page sends the person back to
  the first step. Accepted.
- EC-01-13: The app closes while `/verify` runs → the code may be used up, and the person sees
  `CODE_EXPIRED` and asks for a new one. Accepted.

## 10. States
| Step | Goes to |
|---|---|
| Phone | email (link or card), code (200 or a code still waiting), home (back) |
| Email | phone (link), code (200 or a code still waiting), home (back) |
| Code | phone or email (back or link), account page (200) |

## 11. Out of scope
- Profile screens (RAZ-21) and the signed-in home page.
- Changing the number or email of an existing account (FR-01.6).
- Terms and a privacy policy. They are needed before real users join.
- Production: there is no database and there are no keys yet, so sending a code there would show
  the general error. This version goes to `main` only after they are set up.

## 12. Success metrics
- Primary: AC-01-47 passes in both flows.
- After launch: at least 90% of sent codes lead to a sign-in.
- Guardrail: the home page works as before and stays static.

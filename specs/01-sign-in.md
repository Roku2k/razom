# 01 — Sign-in API

**Status:** ready (v1)
**Depends on:** _core.md, 00-database-connection.md, 13-event-log.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.4.0 (`requestCode`, `verifyCode`, `logout`)
**Decision note:** /decisions/004-sign-in.md
**FRS item:** F-01 (FR-01.1 to FR-01.6)
**Jira:** RAZ-16 (built). The cookie in 4.2, 4.3 and 4.4 is added by 01-sign-in-screens.md (RAZ-18)

## 1. Goal
The server can send a sign-in code, check it, create the account and keep the person signed in.
This spec has no screens; they come in RAZ-18.

## 2. User stories
- US-01-1: As a person with Telegram, I want to sign in with my phone number and a code, so that
  I don't need a password.
- US-01-2: As a person without Telegram, I want to do the same with my email address.
- US-01-3: As a user, I want nobody else to be able to guess their way into my account.

## 3. Terms and settings
- **Address:** the phone number or the email address that a code is sent to.
- **Flow:** `telegram` (phone) or `email`.
- **Phone:** must match `^\+[1-9]\d{7,14}$`. The server does not repair other formats.
- **Email:** whitespace around it is removed and it becomes lower case. Then it must match
  `^[^\s@]+@[^\s@]+\.[^\s@]+$`, have at most 254 characters and no control characters or lone
  surrogates.
- **Request language:** `en` only if the `Accept-Language` header is exactly `en`
  (lower case, no spaces), otherwise `uk`.
  The app always sets this header itself, to `uk` or `en`, the language of the page the person is
  on. A browser's own header, such as `en-US,en;q=0.9`, therefore gives `uk`. This follows
  spec 14: the browser's language setting is not used.

| Environment variable | Used for |
|---|---|
| `AUTH_SECRET` | key for hashing codes and network addresses. Shorter than 32 characters counts as missing everywhere in this spec |
| `TELEGRAM_GATEWAY_TOKEN` | Telegram Gateway |
| `RESEND_API_KEY` | Resend |
| `EMAIL_FROM` | sender of emails; if missing, `Razom <onboarding@resend.dev>` |

They are read when a request needs them, never while building.

## 4. Endpoints
All three are `POST` under `/api/v1/auth/`. Every response has `Cache-Control: no-store`.
Success responses are as in `openapi.yaml`. Errors have the shape
`{"error": {"code", "message"}}`, plus the extra field named below. `message` comes from the
message files in the request language (section 8).

### 4.1 `/code` — send a code
Checks, in this order. The first one that fails gives the answer.

| # | Situation | Answer |
|---|---|---|
| 1 | Body is not a JSON object, or has both or neither of `phone` and `email` | 400 `VALIDATION_ERROR` |
| 2 | Phone or email has a wrong format | 400 `INVALID_PHONE` / `INVALID_EMAIL` |
| 3 | Database, `AUTH_SECRET` or the key of this flow's service is missing, or the database fails at any point | 503 `SERVICE_UNAVAILABLE` |
| 4 | A limit from section 5 is reached | 429 `TOO_MANY_REQUESTS` with `retryAfter` |
| 5 | Telegram says the number has no Telegram, or is invalid | 422 `NO_TELEGRAM`, or 400 `INVALID_PHONE` |
| 6 | The code could not be sent for another reason, or no answer within 10 seconds | 503 `SERVICE_UNAVAILABLE` |
| 7 | Sent | 200 `{"expiresIn": 120, "resendAfter": 60}` |

- Unknown extra fields in the body are ignored. The `Content-Type` header is not checked.
- The code is 4 random digits from a cryptographic random source, `0000` to `9999`.
- Exception: for a test address on dev (00-test-sign-in.md, section 4) the code is the test code, nothing is
  sent, and a missing key of the flow's service is no error.
- The answer never says whether an account exists for the address.
- A removed user gets a code like anyone else and learns about the removal in 4.2.

### 4.2 `/verify` — check the code
"The current code" is the newest **sent** code for this flow and address.

| # | Situation | Answer |
|---|---|---|
| 1 | Body is not a JSON object, has both or neither of `phone` and `email`, or `code` is not a text of 4 digits | 400 `VALIDATION_ERROR` |
| 2 | Phone or email has a wrong format | 400 `INVALID_PHONE` / `INVALID_EMAIL` |
| 3 | Database or `AUTH_SECRET` is missing, or the database fails | 503 `SERVICE_UNAVAILABLE` |
| 4 | No current code, it was already used, or 2 minutes have passed since it was created | 410 `CODE_EXPIRED` |
| 5 | The current code already had 5 wrong attempts | 429 `TOO_MANY_ATTEMPTS` |
| 6 | Wrong code, attempts 1 to 4 | 400 `INVALID_CODE` with `attemptsLeft` 4, 3, 2, 1 |
| 7 | Wrong code, attempt 5 | 429 `TOO_MANY_ATTEMPTS` |
| 8 | Correct code, but the user was removed | 403 `ACCOUNT_REMOVED`; the code is used up |
| 9 | Correct code | 200 with `accessToken`, `expiresIn` 2592000, `isNewUser`, `profileComplete` |

- A 200 also sets the token as the cookie `razom_session` (01-sign-in-screens.md, section 3).
- Rows 1 to 5 never count as an attempt.
- A removed user who enters a wrong code gets `INVALID_CODE`, like anyone else.
- If there is no account for this flow and address, a correct code creates it and `isNewUser` is
  `true`. Otherwise it is `false`, even if the profile was never finished.
- `profileComplete` is defined in 02-profile.md. For a new account it is `false`.
- Marking the code as used, creating the account and creating the session happen in one database
  transaction. If another request created the account in the meantime, for example with an
  earlier code, the existing account is used and the answer is 200 with `isNewUser` false.
- After a 200, and only then, the feature calls
  `logEvent({ name: "code_verified", userId })` (spec 13).

### 4.3 `/logout` — sign out
The header rules are those of 4.4. Valid token → its session is deleted, 204 with no body. Missing, unknown or expired token → 401
`UNAUTHORIZED`. A removed user can also sign out. Other devices stay signed in. With 204 and 401 the
cookie is deleted too. If the database
is missing or fails → 503 `SERVICE_UNAVAILABLE`.

### 4.4 Checking who is signed in
A function in `src/lib/auth/` for all later endpoints. It reads `Authorization: Bearer <token>`
and gives the account, `UNAUTHORIZED` (401) or `ACCOUNT_REMOVED` (403). It reads the account from
the database every time, so a removal works at once; the sessions themselves are kept. The header
must be the word `Bearer` (any case), one space and a token of 43 base64url characters. Anything
else is `UNAUTHORIZED`. A request without this header may bring the token in the cookie
`razom_session` instead. If the database is missing or fails, it gives `SERVICE_UNAVAILABLE` (503).
The function needs no role: it works for every account, with or without a finished profile. A
paused user counts as signed in; the pause is checked where it matters, when joining.

## 5. Limits for sending codes
FR-01.3 gives the 60 seconds. The other limits are new: without them, somebody could keep asking
for codes and guessing, 5 tries at a time.

| Limit | Counted per | Codes that count |
|---|---|---|
| 1 in 60 seconds | flow and address | sent, or being sent |
| 5 in 1 hour | flow and address | sent, or being sent |
| 10 in 24 hours | flow and address | sent, or being sent |
| 30 in 1 hour | network address (IP) | all, also failed ones |

- All windows are rolling: a code counts until it is exactly 60 seconds, 1 hour or 24 hours old. A
  successful sign-in resets nothing.
- For one reached limit of N codes, the wait lasts until the N-th newest counted code leaves the
  window. `retryAfter` is the longest wait of all reached limits, in whole seconds, rounded up.
- Requests that are refused with 400, 429 or because a setting is missing save no row and count
  nowhere.
- The IP is the first value of `x-forwarded-for`, without whitespace. Vercel sets this header
  itself, so a visitor cannot fake it. Without the header the IP limit is skipped.
- Two requests for the same address at the same moment send at most one code. The code row is
  saved before sending, under a database lock for that address.
- Requests from the same IP are also counted one by one, under a second lock for that IP, taken
  after the address lock.
- A failed code (`NO_TELEGRAM`, `INVALID_PHONE` from Telegram, or 503 after sending was tried) gets
  the status `failed`. It starts no waiting time, and the previous code keeps working. A new **sent** code replaces the previous one.

## 6. Sending
Both use `fetch` with a 10-second limit and no retry.

**Telegram:** `POST https://gatewayapi.telegram.org/sendVerificationMessage`, header
`Authorization: Bearer <TELEGRAM_GATEWAY_TOKEN>`, JSON body `phone_number`, `code`, `ttl: 120`.
Sent = the answer has `"ok": true`. Otherwise by its `error`:

| `error` | Answer |
|---|---|
| `PHONE_NUMBER_NOT_FOUND`, `PHONE_NUMBER_NOT_AVAILABLE` | `NO_TELEGRAM` |
| `PHONE_NUMBER_INVALID` | `INVALID_PHONE` |
| anything else | `SERVICE_UNAVAILABLE` |

Telegram's own page does not list these names; they come from an open-source client. If a real
test shows another name, this table is updated.

**Email:** `POST https://api.resend.com/emails`, header `Authorization: Bearer <RESEND_API_KEY>`,
JSON body `from`, `to`, `subject`, `text`. No HTML. Sent = status 2xx.

**Logs:** exactly one line per failed request, and none for the other answers:

| Situation | Log line |
|---|---|
| Telegram answered with an error | `Telegram send failed: <error>`; `UNKNOWN` if it doesn't match `^[A-Z0-9_]{1,64}$` or the answer can't be read |
| Resend answered with a status other than 2xx | `Email send failed: <status>` |
| No answer within 10 seconds, or no connection | `Telegram send failed: TIMEOUT` or `Email send failed: TIMEOUT` |
| A setting is missing | `Sign-in is not configured` |
| The database fails, or any other failure | `Sign-in failed` |

The two lines of spec 13 can come in addition. No line ever has an address, code, token, IP, key
or the text of an exception.

## 7. Data
Three new tables in one new migration. All times are `timestamptz`.

**`users`**

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | primary key, `gen_random_uuid()` |
| `sign_in_method` | text | not null, `telegram` or `email` |
| `phone` | text | unique; required for `telegram`, null for `email` |
| `email` | text | required for `email`; null at first for `telegram` (added later for notifications) |
| `removed_at` | timestamptz | null = not removed |
| `created_at` | timestamptz | not null, `now()` |

- In all three tables the app always gives the times itself; `now()` is only the column default.
- `email` is unique only among users with `sign_in_method` = `email`.
- The rules for `sign_in_method`, `phone` and `email` are also database checks.
- The profile spec adds the other fields.

**`sign_in_codes`**

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | primary key |
| `method` | text | not null, `telegram` or `email` |
| `address` | text | not null |
| `code_hash` | text | not null: HMAC-SHA-256 with `AUTH_SECRET` over the row's `id` and the code |
| `ip_hash` | text | HMAC-SHA-256 with `AUTH_SECRET`, or null |
| `status` | text | not null: `sending`, `sent` or `failed` |
| `wrong_attempts` | smallint | not null, 0 |
| `created_at` | timestamptz | not null, `now()` |
| `used_at` | timestamptz | null = not used |

An index on (`method`, `address`, `created_at`) and one on (`ip_hash`, `created_at`).
Every `/code` request that reaches the limits check first deletes rows older than 24 hours.

**`sessions`**

| Column | Type | Rules |
|---|---|---|
| `token_hash` | text | primary key: SHA-256 of the token |
| `user_id` | uuid | not null, refers to `users`, deleted together with the user |
| `created_at` | timestamptz | not null, `now()` |
| `expires_at` | timestamptz | not null, 30 days after creation, never extended |

The token is 32 random bytes as base64url. Every successful sign-in first deletes expired
sessions.

## 8. Texts
New keys in both message files.

| Key | Ukrainian | English |
|---|---|---|
| `errors.VALIDATION_ERROR` | Перевірте введені дані. | Please check what you entered. |
| `errors.INVALID_PHONE` | Перевірте номер телефону. | Please check the phone number. |
| `errors.INVALID_EMAIL` | Перевірте адресу пошти. | Please check the email address. |
| `errors.NO_TELEGRAM` | Цей номер не зареєстрований у Telegram. Спробуйте увійти через пошту. | This number has no Telegram account. Try signing in by email. |
| `errors.TOO_MANY_REQUESTS` | Забагато запитів. Спробуйте трохи пізніше. | Too many requests. Please try again a little later. |
| `errors.INVALID_CODE` | Неправильний код. | The code is incorrect. |
| `errors.TOO_MANY_ATTEMPTS` | Забагато спроб. Запросіть новий код. | Too many attempts. Please request a new code. |
| `errors.CODE_EXPIRED` | Код більше не дійсний. Запросіть новий. | This code is no longer valid. Please request a new one. |
| `errors.ACCOUNT_REMOVED` | Цей акаунт видалено. | This account has been removed. |
| `errors.UNAUTHORIZED` | Увійдіть ще раз. | Please sign in again. |
| `errors.SERVICE_UNAVAILABLE` | Щось пішло не так. Спробуйте ще раз. | Something went wrong. Please try again. |
| `codeEmail.subject` | Ваш код для Razom: {code} | Your Razom code: {code} |
| `codeEmail.text` | Ваш код для входу в Razom: {code}. Він дійсний 2 хвилини. Якщо ви не запитували код, просто проігноруйте цей лист. | Your code to sign in to Razom is {code}. It is valid for 2 minutes. If you didn't request it, you can ignore this email. |

`{code}` is passed as text, so `0042` keeps its zeros. Telegram writes its own message
text in the language of the person's Telegram; `_core.md` allows this exception.

## 9. Acceptance criteria
"Test" = automated, with PGlite and all migrations applied, fake Telegram and Resend answers and
a fake clock. `@electric-sql/pglite` is a new development dependency. The time comes from one
clock in the app that tests can set. SQL gets it as a value and never uses `now()` in these rules.

**Sending**
- AC-01-1 (test): Given a valid phone, when a code is requested, then Telegram gets one request
  with that phone, 4 digits and `ttl` 120, and the answer is 200 with `expiresIn` 120 and
  `resendAfter` 60.
- AC-01-2 (test): Given ` Name@Example.COM `, when a code is requested, then Resend gets one
  request to `name@example.com` with the subject and text of section 8, in English for
  `Accept-Language: en` and in Ukrainian for `uk`, `en-US,en;q=0.9` and no header.
- AC-01-3 (test): Each case of rows 1 and 2 in 4.1 gives its answer, and nothing is sent or saved.
- AC-01-4 (test): Given the database, `AUTH_SECRET` (missing or 31 characters) or the flow's key is
  missing, then `/code` gives 503 and nothing is sent. The key of the other flow may be missing.
  Given the database or `AUTH_SECRET` is missing, `/verify` gives 503. Given the database is
  missing, `/logout` gives 503. A database that fails gives 503 in all three.
- AC-01-5 (test): Each Telegram error in section 6 gives the answer in its table. A Resend status
  of 403, and no answer for 10 seconds from either service, give 503.
- AC-01-6 (test): Given a code was sent, when a new one is requested after 59 seconds, then the
  answer is 429 with `retryAfter` 1, and also after 59.5 seconds. After 60 seconds it is sent.
- AC-01-7 (test): Given codes sent at 0, 600, 1200, 1800 and 2400 seconds, when a 6th is requested
  at 2401 seconds, then the answer is 429 with `retryAfter` 1199, the longer of the two reached
  limits. At 3600 seconds it is sent. Given 10 codes sent one every 2 hours from 0, when an 11th is
  requested 1 hour after the 10th, then `retryAfter` is 18000. Another address is not affected.
- AC-01-8 (test): Given 30 requests at 0 seconds from one IP for 30 addresses, when a 31st address
  is used at 10 seconds, then the answer is 429 with `retryAfter` 3590. From another IP, or
  without the header, it is sent.
- AC-01-9 (test): Given a code sent at 0 seconds and a failed sending at 61 seconds, then a new
  request at 62 seconds is sent. In a second run without that new request, the code from 0
  seconds still signs the person in at 62 seconds.
- AC-01-10 (test): Given two requests for the same address, the second one starting while the
  fake service has not yet answered the first, then only the first is sent and the second gives
  429 with `retryAfter` 60.

**Checking**
- AC-01-11 (test): Given a new address and the correct code, then an account and a session are
  created and the answer is 200 with `isNewUser` true, `profileComplete` false and `expiresIn`
  2592000. The next sign-in, with ` Name@Example.COM ` instead of `name@example.com`, gives
  `isNewUser` false and the same user.
- AC-01-12 (test): 5 wrong codes give `attemptsLeft` 4, 3, 2, 1 and then `TOO_MANY_ATTEMPTS`.
  After that, the correct code also gives `TOO_MANY_ATTEMPTS`.
- AC-01-13 (test): A code works 119.999 seconds after it was created and gives `CODE_EXPIRED` at
  exactly 120 seconds.
- AC-01-14 (test): `CODE_EXPIRED` for an address without a code, for a code used before, and for
  the correct code of the other flow or another address.
- AC-01-15 (test): Given a new code was sent, then the previous code gives `INVALID_CODE` (the
  test sets the codes, so that they differ).
- AC-01-16 (test): Given the same correct code is sent twice with `Promise.all`, then one answer
  is 200, the other is 410, and there is one account and one session.
- AC-01-17 (test): Given 10 wrong codes are sent with `Promise.all`, then exactly 4 answers are
  `INVALID_CODE` and 6 are `TOO_MANY_ATTEMPTS`.
- AC-01-18 (test): Given a removed user and the correct code, then the answer is 403, no session
  is created and the code cannot be used again.
- AC-01-19 (test): Each case of rows 1 and 2 in 4.2 gives its answer, and `wrong_attempts` stays
  the same.
- AC-01-20 (test): A 200 records one `code_verified` event with the user ID; other answers record
  none. If saving the event fails, the answer is still 200.

**Sessions**
- AC-01-21 (test): The function of 4.4 gives the user for a valid token; `UNAUTHORIZED` for no
  header and no cookie, `Bearer` without a token, a token without `Bearer`, two spaces, 42 characters, an
  unknown token and a session exactly 30 days old; and `ACCOUNT_REMOVED` once
  `removed_at` is set.
- AC-01-22 (test): Given a user signed in on two devices, when one signs out, then the answer is
  204, that token stops working and the other one still works. Signing out again gives 401. A removed
  user gets 204.

**Safety**
- AC-01-23 (test): After a complete sign-in with a fixed code, token and IP, no column of the
  three tables equals the code, and no column contains the token or the IP.
- AC-01-24 (test): Each situation in the log table of section 6 logs exactly its line, and the
  answers 200, 204, 400, 401, 403, 410, 429 and 422 log nothing, except the Telegram line for
  422 and for `INVALID_PHONE` from Telegram.
- AC-01-25 (test): Every response has `Cache-Control: no-store`, and every error has the text of
  section 8 in the request language.
- AC-01-26 (test): The database refuses a second user with the same phone, a second `email` user
  with the same email, a `telegram` user without a phone and an `email` user with a phone. It
  allows a `telegram` user whose `email` equals another user's sign-in email.
- AC-01-27 (test): Codes older than 24 hours are deleted by the next request for a code, and
  expired sessions by the next successful sign-in.

**Whole system**
- AC-01-28 (manual): After the merge, Neon shows the three new empty tables and `/api/health` on
  dev still shows `{"database":"ok"}`.
- AC-01-29 (manual, checked when the screens of RAZ-18 are on dev): Valerii gets a real code on his own
  Telegram number and on his own email address and signs in with each.

## 10. Edge cases
- EC-01-1: The service sends the code but answers after more than 10 seconds → the person has a
  code that doesn't work, sees "Something went wrong" and can request a new one at once. Accepted.
- EC-01-2: The server stops while sending → the row stays `sending`. It counts for the limits, so
  the person waits 60 seconds. Covered by section 5, no extra test.
- EC-01-3: One person uses both flows → two separate accounts (FR-01.1), even if the
  notification email of one is the sign-in email of the other. AC-01-14 covers that the
  codes are separate.
- EC-01-4: Somebody requests codes for another person's address → the owner gets at most 10
  messages a day and may have to wait before signing in. Accepted for the MVP.
- EC-01-5: Many people share one IP, for example a mobile network → the 30-per-hour limit could
  stop some of them. Checked after launch.

- EC-01-6: A phone number gets a new owner → the new owner can sign in to the old account.
  Accepted for the MVP.
- EC-01-7: The code was sent but saving `sent` fails → same as EC-01-1. Accepted.
- EC-01-8: Somebody guesses codes for one address all day → at most 50 guesses of 10,000 in 24
  hours, a chance of about 0.5%. Accepted for the MVP; more digits would lower it.
- EC-01-9: Resend refuses an address that doesn't exist → 503 with the general text. Accepted.

## 11. States
| Code status | Entered when | Leaves when |
|---|---|---|
| `sending` | a request passed the limits | the service answers or 10 seconds pass; if the server stops in between, it stays until it is deleted after 24 hours |
| `sent` | the service accepted it | never; it is deleted after 24 hours |
| `failed` | the service refused it or didn't answer | never; it is deleted after 24 hours |

## 12. Out of scope
- Screens, and where the browser keeps the token: see 01-sign-in-screens.md (RAZ-18), which adds
  a cookie to `/verify`, `/logout` and section 4.4.
- Test accounts with a fixed code (RAZ-17). This spec adds no way around the real code.
- Profile fields and `GET /me` (RAZ-20).
- Changing the phone number or sign-in email, and deleting an account.
- Keys for production, a domain for emails and Telegram credit. All are needed before launch.

## 13. Success metrics
- Primary: AC-01-28 passes after the merge, and AC-01-29 in both flows once RAZ-18 is on dev.
- After launch: at least 90% of sent codes lead to a sign-in.
- Guardrail: the existing pages and `/api/health` work as before, also where no database is set.

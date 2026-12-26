# 01 — Sign-in API

**Status:** ready (v1)
**Depends on:** _core.md, 00-database-connection.md, 13-event-log.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.3.0 (`requestCode`, `verifyCode`, `logout`)
**Decision note:** /decisions/004-sign-in.md
**FRS item:** F-01 (FR-01.1 to FR-01.6)
**Jira:** RAZ-16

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
- **Email:** spaces around it are removed and it becomes lower case. Then it must match
  `^[^\s@]+@[^\s@]+\.[^\s@]+$` and have at most 254 characters.
- **Request language:** `en` if the `Accept-Language` header starts with `en` (any case),
  otherwise `uk`.

| Environment variable | Used for |
|---|---|
| `AUTH_SECRET` | key for hashing codes and network addresses; at least 32 characters |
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
| 3 | Database, `AUTH_SECRET` or the key of this flow's service is missing | 503 `SERVICE_UNAVAILABLE` |
| 4 | A limit from section 5 is reached | 429 `TOO_MANY_REQUESTS` with `retryAfter` |
| 5 | Telegram says the number has no Telegram | 422 `NO_TELEGRAM` |
| 6 | The code could not be sent for another reason, or no answer within 10 seconds | 503 `SERVICE_UNAVAILABLE` |
| 7 | Sent | 200 `{"expiresIn": 120, "resendAfter": 60}` |

- The code is 4 random digits from a cryptographic random source, `0000` to `9999`.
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

- Rows 1 to 5 never count as an attempt.
- If there is no account for this flow and address, a correct code creates it and `isNewUser` is
  `true`. Otherwise it is `false`, even if the profile was never finished.
- `profileComplete` is always `false` for now. The profile spec (RAZ-20) replaces this.
- Marking the code as used, creating the account and creating the session happen in one database
  transaction.
- After a 200, and only then, the feature calls
  `logEvent({ name: "code_verified", userId })` (spec 13).

### 4.3 `/logout` — sign out
Valid token → its session is deleted, 204 with no body. Missing, unknown or expired token → 401
`UNAUTHORIZED`. A removed user can also sign out. Other devices stay signed in. If the database
is missing or fails → 503 `SERVICE_UNAVAILABLE`.

### 4.4 Checking who is signed in
A function in `src/lib/auth/` for all later endpoints. It reads `Authorization: Bearer <token>`
and gives the user, `UNAUTHORIZED` (401) or `ACCOUNT_REMOVED` (403). It reads the user from the
database every time, so a removal works at once.

## 5. Limits for sending codes
FR-01.3 gives the 60 seconds. The other limits are new: without them, somebody could keep asking
for codes and guessing, 5 tries at a time.

| Limit | Counted per | Codes that count |
|---|---|---|
| 1 in 60 seconds | flow and address | sent, or being sent |
| 5 in 1 hour | flow and address | sent, or being sent |
| 10 in 24 hours | flow and address | sent, or being sent |
| 30 in 1 hour | network address (IP) | all, also failed ones |

- `retryAfter` is the number of whole seconds, rounded up, until all reached limits allow a code.
- The IP is the first value of `x-forwarded-for`. Without that header the IP limit is skipped.
- Two requests for the same address at the same moment send at most one code. The code row is
  saved before sending, under a database lock for that address.
- A failed code (`NO_TELEGRAM` or 503) starts no waiting time, and the previous code keeps
  working. A new **sent** code replaces the previous one.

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

**Logs:** a failed send logs `Telegram send failed: <error>` or `Email send failed: <status>`.
The Telegram error is logged only if it matches `^[A-Z0-9_]{1,64}$`, otherwise `UNKNOWN`. With no
answer in time, both say `TIMEOUT`. Any other failure logs `Sign-in failed`. No log line ever has
an address, code, token, IP, key or the text of an exception.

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

`{code}` is passed as text, so `0042` keeps its zeros. Telegram writes its own message text.

## 9. Acceptance criteria
"Test" = automated, with PGlite and all migrations applied, fake Telegram and Resend answers and
a fake clock. `@electric-sql/pglite` is a new development dependency. The time comes from one
clock that tests can set, also inside SQL, instead of `now()`.

**Sending**
- AC-01-1 (test): Given a valid phone, when a code is requested, then Telegram gets one request
  with that phone, 4 digits and `ttl` 120, and the answer is 200 with `expiresIn` 120 and
  `resendAfter` 60.
- AC-01-2 (test): Given ` Name@Example.COM `, when a code is requested, then Resend gets one
  request to `name@example.com` with the subject and text of section 8, in English for
  `Accept-Language: en-GB` and in Ukrainian for `uk`, `fr` and no header.
- AC-01-3 (test): Each case of rows 1 and 2 in 4.1 gives its answer, and nothing is sent or saved.
- AC-01-4 (test): Given the database, `AUTH_SECRET` (missing or shorter than 32 characters) or the
  flow's key is missing, then the answer is 503 and nothing is sent. The key of the other flow
  may be missing.
- AC-01-5 (test): Each Telegram error in section 6 gives the answer in its table. A Resend status
  of 403, and no answer for 10 seconds from either service, give 503.
- AC-01-6 (test): Given a code was sent, when a new one is requested after 59 seconds, then the
  answer is 429 with `retryAfter` 1. After 60 seconds it is sent.
- AC-01-7 (test): The 6th code within 1 hour and the 11th within 24 hours for one address give 429
  with the right `retryAfter`. Another address is not affected.
- AC-01-8 (test): The 31st request within 1 hour from one IP gives 429, for any addresses.
- AC-01-9 (test): Given sending failed, when a new code is requested at once, then it is sent. The
  code sent before the failure still works until it expires.
- AC-01-10 (test): Given two requests for the same address start together, then exactly one is
  sent and the other gives 429.

**Checking**
- AC-01-11 (test): Given a new address and the correct code, then an account and a session are
  created and the answer is 200 with `isNewUser` true, `profileComplete` false and `expiresIn`
  2592000. The next sign-in gives `isNewUser` false and the same user.
- AC-01-12 (test): 5 wrong codes give `attemptsLeft` 4, 3, 2, 1 and then `TOO_MANY_ATTEMPTS`.
  After that, the correct code also gives `TOO_MANY_ATTEMPTS`.
- AC-01-13 (test): A code works 119 seconds after it was created and gives `CODE_EXPIRED` after
  120 seconds.
- AC-01-14 (test): `CODE_EXPIRED` for an address without a code, for a code used before, and for
  the correct code of the other flow or another address.
- AC-01-15 (test): Given a new code was sent, then the previous code gives `INVALID_CODE` (the
  test uses two different codes).
- AC-01-16 (test): Given the same correct code is sent twice at the same moment, then one answer
  is 200, the other is 410, and there is one account and one session.
- AC-01-17 (test): Given 10 wrong codes are sent at the same moment, then exactly 4 answers are
  `INVALID_CODE` and 6 are `TOO_MANY_ATTEMPTS`.
- AC-01-18 (test): Given a removed user and the correct code, then the answer is 403, no session
  is created and the code cannot be used again.
- AC-01-19 (test): Each case of rows 1 and 2 in 4.2 gives its answer, and `wrong_attempts` stays
  the same.
- AC-01-20 (test): A 200 records one `code_verified` event with the user ID; other answers record
  none. If saving the event fails, the answer is still 200.

**Sessions**
- AC-01-21 (test): The function of 4.4 gives the user for a valid token; `UNAUTHORIZED` for a
  missing, unknown or malformed one and one older than 30 days; and `ACCOUNT_REMOVED` once
  `removed_at` is set.
- AC-01-22 (test): Given a user signed in on two devices, when one signs out, then the answer is
  204, that token stops working and the other one still works. Signing out again gives 401.

**Safety**
- AC-01-23 (test): After a complete sign-in, no column of any table contains the code, the token
  or the IP as readable text.
- AC-01-24 (test): In all failure tests above, the log has only lines allowed by section 6.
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
- AC-01-29 (manual, together with the screens in RAZ-18): Valerii gets a real code on his own
  Telegram number and on his own email address and signs in with each.

## 10. Edge cases
- EC-01-1: The service sends the code but answers after more than 10 seconds → the person has a
  code that doesn't work, sees "Something went wrong" and can request a new one at once. Accepted.
- EC-01-2: The server stops while sending → the row stays `sending`. It counts for the limits, so
  the person waits 60 seconds. Covered by section 5, no extra test.
- EC-01-3: One person uses both flows → two separate accounts (FR-01.1). AC-01-14 covers that the
  codes are separate.
- EC-01-4: Somebody requests codes for another person's address → the owner gets at most 10
  messages a day and may have to wait before signing in. Accepted for the MVP.
- EC-01-5: Many people share one IP, for example a mobile network → the 30-per-hour limit could
  stop some of them. Checked after launch.

## 11. States
| Code status | Entered when | Leaves when |
|---|---|---|
| `sending` | a request passed the limits | the service answers or 10 seconds pass |
| `sent` | the service accepted it | never; it is deleted after 24 hours |
| `failed` | the service refused it or didn't answer | never; it is deleted after 24 hours |

## 12. Out of scope
- Screens, and where the browser keeps the token (RAZ-18).
- Test accounts with a fixed code (RAZ-17). This spec adds no way around the real code.
- Profile fields and `GET /me` (RAZ-20).
- Changing the phone number or sign-in email, and deleting an account.
- Keys for production, a domain for emails and Telegram credit. All are needed before launch.

## 13. Success metrics
- Primary: AC-01-29 passes in both flows.
- After launch: at least 90% of sent codes lead to a sign-in.
- Guardrail: the existing pages and `/api/health` work as before, also where no database is set.

# 00 — Test sign-in and test users on dev

**Status:** ready (v1)
**Depends on:** _core.md, 00-database-connection.md, 01-sign-in.md, 01-sign-in-screens.md,
02-profile.md, 02-profile-screens.md
**API:** no change
**Jira:** RAZ-17

IDs continue after those of 00-database-connection.md with a gap on purpose: criteria from AC-00-20,
edge cases from EC-00-10.

## 1. Goal
Valerii, and later a QA agent, can sign in on dev as many different people without real codes, and
dev has enough made-up users to test groups. In production this cannot be switched on.

Why now: until Razom has its own domain, Resend delivers only to Valerii's own address (decision
004), so nobody can test a new account on dev by email.

## 2. User stories
- US-00-3: As a tester, I want to sign in with a fixed code, so that I don't need a real phone or inbox.
- US-00-4: As a tester, I want a new empty account whenever I need one.
- US-00-5: As a tester, I want ready users with complete profiles, so that I can test groups.

## 3. Terms
- **Test address:** an address that can belong to no real person. The patterns are for the value that the
  server works with: an email after whitespace is removed and it is in lower case, a phone as it arrives.
  The sign-in screen removes the spaces that a person types in a phone number.

| Flow | Pattern | Example, as typed | Why nobody owns it |
|---|---|---|---|
| `email` | `^[a-z0-9-]{1,40}@razom\.test$` | `new-1@razom.test` | `.test` is reserved for testing |
| `telegram` | `^\+3800\d{8}$` | `+380 00 000 00 01` | no Ukrainian number has a 0 right after +380 |

- **Test code:** the 4 digits in the environment variable `TEST_SIGN_IN_CODE`. Valerii sets it in
  Vercel for the branch `dev` only. It is never in the repo, which is public, and never in a log.
- **Test sign-in is on** only when all of these are true:

| Variable | Value |
|---|---|
| `VERCEL_ENV` | `preview` |
| `VERCEL_GIT_COMMIT_REF` | `dev` |
| `VERCEL_GIT_REPO_OWNER` | `Roku2k` |
| `TEST_SIGN_IN_CODE` | exactly 4 digits, without whitespace |

The first three are the rule for migrations (00-database-connection.md, section 4), and the same
function decides them. Vercel sets them itself. On `main`, `release`, a PR preview, a local computer
and in CI, test sign-in is therefore off, even if somebody sets `TEST_SIGN_IN_CODE` there. No other
setting, header, address or page can switch it on.

## 4. Signing in
When test sign-in is on and `/auth/code` gets a test address, two things differ from 01-sign-in.md:
1. The code is the test code, not a random one.
2. Nothing is sent, and the key of the flow's service is not needed. The code counts as sent.

Everything else stays: the checks and their order, the limits, the 2 minutes, the 5 attempts, the saved
hash, the answers and the screens. `/auth/verify` does not change at all and knows nothing about test
sign-in.

- Every other address on dev works as before, with a random code that is really sent. The test code does
  not work for it.
- When test sign-in is off, a test address is an ordinary address: the code is random and sending is
  tried.
- **A new empty account:** sign in with a name that was not used before, such as `new-2@razom.test`.
- The screens show no hint that test sign-in exists.

## 5. Test users
Twelve users with complete profiles: `woman1@razom.test` to `woman6@razom.test` and `man1@razom.test` to
`man6@razom.test`. A tester can sign in as any of them (section 4).

| Field | Value |
|---|---|
| Sign-in method | `email` |
| Gender | as in the address |
| First name | common Ukrainian first names, 12 different ones, in Cyrillic |
| Birth date | 12 different ones, aged 21 to 44 on 1 January 2027 |
| Interests | 3 to 7 from the list; the 12 users together cover every interest category |
| Job line, icebreakers | filled for half of the users, empty for the others |
| Language | `uk` for eight, `en` for four |
| Photo | a simple drawn figure, a different color for each user, made with `sharp`. No photo of a person |

All values follow the rules of 02-profile.md, and all of them are made up.

**The script** runs in the Vercel build after the migration step, and only if that step succeeded. It
works only when the first three variables of section 3 have their values; otherwise it prints
"Test users skipped" and succeeds. It does not need `TEST_SIGN_IN_CODE`.
- It creates the users that are missing, each together with the photo in one transaction.
- It never changes or deletes a user that exists, so a tester's changes stay.
- It records no events (spec 13). `profile_completed_at` is set from the start, so `profile_completed` is
  never recorded for these 12 users.
- It uses `DATABASE_URL_UNPOOLED`, like the migrations. If that is missing, it counts as a failure.
- It prints one line: "Test users: <n> created". If it fails, it prints "Test users failed", without the
  text of the error, and the deployment goes on, because dev works without them.

## 6. Acceptance criteria
"Test" = automated test, with PGlite where a database is needed. "Manual" = checked by Valerii on dev.

**When it is on**
- AC-00-20 (test, one case per row): Test sign-in is on with the four values of section 3. It is off when
  any one of them is missing or different. Cases include `VERCEL_ENV` = `production` with the branch `main`
  and with the branch `dev`, the branch `release`, a PR branch, another owner, no variables at all, and,
  with the first three right, the codes ` 1234`, `123`, `12345`, `12a4`, an empty text and no code.
- AC-00-21 (test): Given `VERCEL_ENV` = `production` and all other values right, when a code is requested
  for a test address of each flow, then the service gets one request with a random code, and the test code
  gives `INVALID_CODE`. The random source is fixed in this test and in AC-00-24, so that the random code differs
  from the test code.

**Signing in**
- AC-00-22 (test): Given test sign-in is on, when a code is requested for a test address of each flow, then
  the answer is 200 `{"expiresIn": 120, "resendAfter": 60}` and no request goes to Telegram or Resend, also
  when `TELEGRAM_GATEWAY_TOKEN` and `RESEND_API_KEY` are missing.
- AC-00-23 (test): Given a code was requested for a new test address, when the test code is verified, then the
  answer is 200 with `isNewUser` true and `profileComplete` false. When 60 seconds pass, a code is requested
  again and the test code is verified, then `isNewUser` is false. The clock is set by the test.
- AC-00-24 (test): Given test sign-in is on, when a code is requested for an ordinary address of each flow,
  then a random code is sent, and the test code gives `INVALID_CODE`. Addresses that only look like a test
  address are ordinary: `a@razom.test.com`, `a@x.razom.test`, `a.b@razom.test`, `+3800000000012` and
  `+380500000001`.
- AC-00-25 (test): ` New-1@RAZOM.test ` is the test address `new-1@razom.test`.
- AC-00-26 (test): For a test address, a second code within 60 seconds gives 429, the code expires after
  2 minutes, and 5 wrong codes give `TOO_MANY_ATTEMPTS`.
- AC-00-27 (test): Given a test code that is nowhere else in the test data, when a code is requested and verified
  with the right and with a wrong code, then the test code is in no log line, in no answer and in no text column
  of any table.

**Test users**
- AC-00-28 (test): Given an empty database and the clock at 1 January 2027, when the script runs, then there are the 12 users of section 5,
  6 women and 6 men. Every value passes the checks of `PATCH /me`, every photo is a JPEG that `PUT /me/photo`
  accepts, `profileComplete` is true for each of them, and `profile_completed_at` is set.
- AC-00-29 (test): When it runs again after one user was changed and one was deleted, then only the deleted one
  is created and the changed one stays as it is.
- AC-00-30 (test, one case per row): The script runs when the first three values of section 3 are right, also
  without `TEST_SIGN_IN_CODE`. When any of these three is missing or different, it prints "Test users skipped" and touches no database.
- AC-00-31 (test): If the database fails or `DATABASE_URL_UNPOOLED` is missing, then the script prints "Test users failed", without the connection
  string or the text of the error, and ends with exit code 0.
- AC-00-32 (test): In `package.json` the script comes after `next build` and the migration step, and runs only
  if both succeeded.
- AC-00-33 (test): The script records no events.

**Whole system**
- AC-00-34 (manual): On dev, Valerii signs in with `new-1@razom.test` and the test code and lands on step 1 of the
  profile. The same works with `+380 00 000 00 01`.
- AC-00-35 (manual): On dev, Valerii signs in as `woman1@razom.test`, and **Profile** (`/account`) shows her name, age, interests
  and photo.
- AC-00-36 (manual): On the `release` address, asking for a code for `new-1@razom.test` shows the general error,
  because Resend refuses the address or has no key there.

## 7. Edge cases
- EC-00-10: `TEST_SIGN_IN_CODE` is changed → the new code works after the next deployment of dev. A code that
  was requested before keeps the old value for its 2 minutes.
- EC-00-11: `release` uses the database of dev for now (00-database-connection.md, section 9) → the test users are
  there too, but nobody can request a test code there. Accepted. Production gets its own database.
- EC-00-12: Somebody guesses the test code → they get only made-up accounts, and dev is behind the Vercel login.
  Accepted. If dev is ever opened to the public, this spec has to be looked at again.
- EC-00-13: Two deployments of dev run the script at the same moment → each user exists once, because the
  sign-in email is unique; the second script skips it.
- EC-00-14: The profile rules change later, for example a new required field → the 12 users may become incomplete.
  The spec that changes the rules says what happens to them.
- EC-00-15: Many test accounts collect on dev → accepted.
- EC-00-16: `TEST_SIGN_IN_CODE` is missing or wrong on dev → test sign-in is off, a code for a test address cannot be
  sent, and the general error is shown (503). Covered by AC-00-20.
- EC-00-17: Test sign-ins and new test accounts record the usual events on dev → accepted. The goals of the BRD are
  measured in production only.
- EC-00-18: A tester reaches the limit of 30 codes per hour from one network → they wait. Accepted, also for a QA agent:
  a session lasts 30 days, so few codes are needed.
- EC-00-19: One of the 12 users was removed or has no photo any more → it exists, so the script leaves it as it is.

## 8. States and data
No new tables, columns or states. One new environment variable, `TEST_SIGN_IN_CODE`.

## 9. Out of scope
- Changing the time on dev, and test breakfasts (later parts of RAZ-4).
- Deleting or resetting accounts.
- Emails and Telegram messages other than the sign-in code. Later specs that send them must not send to test
  addresses.
- Sending real codes to other people (needs Razom's own domain and Telegram credit).

## 10. Success metrics
- A tester gets a new empty account on dev in under one minute, without the database or a real inbox.
- Guardrail: the number of ways to use test sign-in in production stays zero (AC-00-20, AC-00-21).

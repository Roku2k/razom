# 14 — Ukrainian and English interface

**Status:** approved (v1)
**Depends on:** _core.md
**FRS item:** F-14 (FR-14.1, FR-14.2)
**Jira:** RAZ-13
**Scope of this spec:** the language setup and a first simple home page that uses it.
Later screens add their texts to the same files.

## 1. Goal
Every screen built from now on works in Ukrainian and English from the start.

## 2. User stories
- US-14-1: As a new visitor, I want to see Razom in Ukrainian, so that I understand it
  straight away.
- US-14-2: As a visitor who prefers English, I want to switch the language and have it
  remembered, so that I don't switch every time.

## 3. Rules

### 3.1 Addresses
- Every page has its language in the address: `/uk/...` or `/en/...`.
- An address without a language redirects (307) to the same path with one, keeping the query:
  `/join?x=1` → `/uk/join?x=1`.
- The language for that redirect is the remembered one (3.2), otherwise Ukrainian. The
  browser's own language setting is **not** used.
- The language in the address always wins over the remembered one, and opening a link never
  changes the remembered one.
- Not redirected: `/api/...`, `/_next/...` and files in `public/` (paths with a file extension).

### 3.2 Remembering the choice
- Only the language switch saves the choice, in a cookie `razom_lang` with the value `uk` or
  `en`: `Path=/`, `Max-Age` of 365 days, `SameSite=Lax`.
- Any other value in the cookie is treated as no choice.

### 3.3 Texts
- Texts live in `messages/uk.json` and `messages/en.json` with the same keys. Components
  contain no visible text of their own, including `alt` and `aria-label`.
- Library: `next-intl`, because Ukrainian needs several plural forms (1 місце, 2 місця,
  5 місць). If it can't keep the pages static with `cacheComponents` on, use
  `intl-messageformat` with the two files instead and say so in the PR.

### 3.4 Home page
Replaces the Next.js starter page. It has only a heading, one sentence and the language
switch, in plain styling that is readable on a phone 360 px wide.

| Key | `uk` | `en` |
|---|---|---|
| `home.title` | Razom — сніданки з новими людьми в Одесі | Razom — breakfast with new people in Odesa |
| `home.subtitle` | Невеликі компанії, спільні інтереси, одна кав'ярня у вихідний. | Small groups, shared interests, one café at the weekend. |
| `language.label` | Мова | Language |
| `notFound.title` | Такої сторінки немає | This page doesn't exist |
| `notFound.home` | На головну | Go to the home page |

The switch shows both languages by their own names, "Українська" and "English", in both
versions. The current one is marked with `aria-current="true"`.

## 4. Acceptance criteria
"Test" = automated test. "Manual" = checked by Valerii on dev.

**Addresses**
- AC-14-1 (test): Given no `razom_lang` cookie, when `/` is opened, then it redirects to `/uk`,
  also when the browser sends `Accept-Language: en`.
- AC-14-2 (test): Given the cookie is `en`, when `/` is opened, then it redirects to `/en`.
- AC-14-3 (test): Given the cookie is `fr` or empty, when `/` is opened, then it redirects to
  `/uk`.
- AC-14-4 (test): Given no cookie, when `/join?x=1` is opened, then it redirects to
  `/uk/join?x=1`.
- AC-14-5 (test): Given the cookie is `uk`, when `/en` is opened, then there is no redirect and
  the response does not set `razom_lang`.
- AC-14-6 (test): When `/api/health`, `/_next/static/x.js` or `/file.svg` is requested, then
  there is no redirect.

**Pages**
- AC-14-7 (test): When the home page is rendered in `uk` and in `en`, then it shows the title,
  subtitle and label from the table in 3.4 for that language.
- AC-14-8 (test): When a page is rendered in `uk` or `en`, then `<html lang>` is `uk` or `en`,
  and the page title in the browser tab is `home.title` in that language.
- AC-14-9 (test): Given the home page in either language, then the switch shows "Українська"
  and "English", and only the current one has `aria-current="true"`.
- AC-14-10 (manual): When `/uk/nothing-here` or `/en/nothing-here` is opened, then a "not
  found" page appears in that language with a link to its home page.

**Switching**
- AC-14-11 (test): Given the path `/uk/join` with the query `?x=1`, then the function that
  builds the switch link returns `/en/join?x=1` for English.
- AC-14-12 (test): When a language is chosen, then the cookie text written is exactly
  `razom_lang=<uk|en>; Path=/; Max-Age=31536000; SameSite=Lax`.
- AC-14-13 (manual): Given Valerii switches to English on dev, closes the browser and opens
  `https://razom-dev.vercel.app`, then he sees English.

**Texts**
- AC-14-14 (test): `messages/uk.json` and `messages/en.json` have exactly the same keys, no
  empty values, and the same placeholders in each text. The test names the key that differs.
- AC-14-15 (test): Given a text with a count, when it is formatted in Ukrainian with 1, 2 and
  5, then the results are "1 місце", "2 місця" and "5 місць". The test uses its own text, not
  one from the message files.
- AC-14-16 (test): The app's fonts are loaded with the `cyrillic` subset as well as `latin`.

**Build**
- AC-14-17 (manual, by the developer or reviewer): the `next build` output lists the pages for
  `/uk` and `/en` as static, not dynamic.

## 5. Edge cases
- EC-14-1: `/fr` or `/EN` → not a language, so it redirects to `/uk/fr` or `/uk/EN`, which is
  the "not found" page.
- EC-14-2: Cookies are blocked → the switch still works for the current page; the choice is
  not remembered.
- EC-14-3: A key is missing in one file → AC-14-14 fails in CI, so it never reaches users.

## 6. States and data
No database changes. The only stored data is the `razom_lang` cookie.

## 7. Out of scope
- The language in the user's profile and in settings (F-02, F-15). Once a user signs in, the
  profile spec decides how the two work together.
- Emails and server messages in both languages.
- The final design of the home page.

## 8. Success metrics
- Primary: AC-14-13 passes on dev.
- Guardrail: `/api/health` still answers without a redirect.

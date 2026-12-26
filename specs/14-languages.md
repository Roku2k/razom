# 14 — Ukrainian and English interface, home page

**Status:** approved (v2)
**Depends on:** _core.md
**FRS item:** F-14 (FR-14.1, FR-14.2)
**Jira:** RAZ-13 (v1, built), RAZ-22 (v2, the home page design)
**Scope of this spec:** the language setup and the home page that uses it.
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
The picture in `specs/assets/14-home-page.png` shows the layout. The values below win where
they differ from the picture.

From top to bottom, on one screen:
1. The language switch, top right.
2. The full logo from `specs/assets/razom-logo.svg`, 78 px high (281 px wide), centered in the free space.
   Copy the file to `public/`; don't redraw it.
3. The title (`h1`) and the sentence, centered.
4. The Continue button, full width. It is a link to `/<lang>/sign-up`.

The content is at most 390 px wide and centered on larger screens. On screens lower than the
content the page scrolls; nothing overlaps.

| Key | `uk` | `en` |
|---|---|---|
| `home.tabTitle` | Razom — сніданки з новими людьми в Одесі | Razom — breakfast with new people in Odesa |
| `home.title` | Сніданки з новими людьми в Одесі | Breakfast with new people in Odesa |
| `home.subtitle` | Невеликі компанії, спільні інтереси, одна кав'ярня у вихідний. | Small groups, shared interests, one café at the weekend. |
| `home.logoAlt` | Razom | Razom |
| `home.continue` | Продовжити | Continue |
| `signUp.soonTitle` | Реєстрація скоро відкриється | Sign-up is opening soon |
| `signUp.soonText` | Ми ще готуємо цю сторінку. | We're still working on this page. |
| `language.label` | Мова | Language |
| `language.uk` | Українська | Українська |
| `language.en` | English | English |
| `language.ukShort` | UA | UA |
| `language.enShort` | EN | EN |
| `notFound.title` | Такої сторінки немає | This page doesn't exist |
| `notFound.home` | На головну | Go to the home page |

The switch shows "UA" and "EN" in both versions. `language.label` is not visible: it is the
`aria-label` of the switch. For screen readers each link is named with
the short and the full name, for example "UA, Українська". The current one is marked with
`aria-current="true"`.

### 3.5 "Coming soon" page
`/<lang>/sign-up` shows `signUp.soonTitle` as the `h1`, `signUp.soonText` under it, and a link
home with the text `notFound.home`, styled as the button. The browser tab shows `signUp.soonTitle`. The real sign-up
(RAZ-18) replaces this page.

This page and the "not found" page have the language switch in the same place as the home page,
and no logo. Their heading, text and link are centered in the free space. On both, the switch
leads to the same path in the other language.

### 3.6 Look
- **Font:** Manrope (Google Fonts, `latin` and `cyrillic`, weights 400 to 800) for the whole app.
  It replaces Geist, Geist Mono and the Arial rule in `globals.css`.
- **Always light:** remove the dark-mode rule from `globals.css` and set `color-scheme: light`. The logo has no version for
  dark backgrounds.
- Colors are CSS variables in `globals.css` with these names:

| Name | Value | Used for |
|---|---|---|
| `--ink` | `#1C2333` | Text, button background |
| `--ink-muted` | `#5B6473` | The sentence, the language not chosen |
| `--on-ink` | `#FFFFFF` | Button text |
| `--surface-raised` | `#FFFFFF` | Page background, the chosen language |
| `--surface-sunken` | `#F2F3F5` | Switch background |

| Element | Size |
|---|---|
| Side margins | 24 px; 24 px above the switch, 28 px below the button |
| Title | 28 px, weight 800, line height 1.15, letter spacing -0.02em |
| Sentence | 16 px, weight 400, line height 1.5, 12 px below the title |
| Button | 56 px high, corners 16 px, text 16 px weight 700, 32 px below the sentence |
| Switch | Fully rounded, 4 px padding, text 13 px weight 700; each link can be tapped in an area at least 44 px high and 44 px wide |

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
- AC-14-7 (test): When the home page is rendered in `uk` and in `en`, then it shows
  `home.title`, `home.subtitle` and `home.continue` for that language, and the switch has
  `language.label` as its `aria-label`.
- AC-14-8 (test): When a page is rendered in `uk` or `en`, then `<html lang>` is `uk` or `en`,
  and the title in the browser tab of the home page is `home.tabTitle` in that language.
- AC-14-9 (test): Given the home page in either language, then the switch shows "UA" and
  "EN", their accessible names are "UA, Українська" and "EN, English", and only the current
  one has `aria-current="true"`.
- AC-14-10 (manual): When `/uk/nothing-here` or `/en/nothing-here` is opened, then a "not
  found" page appears in that language with a link to its home page.

- AC-14-18 (test): Given the home page in `uk` or `en`, then the Continue button is a link to
  `/uk/sign-up` or `/en/sign-up`.
- AC-14-19 (test): When `/uk/sign-up` and `/en/sign-up` are rendered, then each shows the texts
  from 3.5 in its language and a link to `/uk` or `/en`, and the tab title is
  `signUp.soonTitle`.
- AC-14-23 (test): When the "coming soon" and the "not found" page are rendered, then each
  shows the language switch and no logo.
- AC-14-20 (test): Given the home page, then the logo is `razom-logo.svg` with `home.logoAlt` as
  its alternative text, and the visible text of the page contains no other "Razom".
- AC-14-21 (test): `globals.css` contains the five colors from 3.6 with these values and no
  `prefers-color-scheme` rule, and sets `color-scheme: light`.
- AC-14-22 (manual): On a phone, `/uk` looks like the picture, also when the phone is in dark
  mode, and everything fits without sideways scrolling.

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
- AC-14-16 (test): The app's font is Manrope, loaded with the `latin` and `cyrillic` subsets.

**Build**
- AC-14-17 (manual, by the developer or reviewer): the `next build` output lists the pages for
  `/uk`, `/en`, `/uk/sign-up` and `/en/sign-up` as static, not dynamic.

## 5. Edge cases
- EC-14-1: `/fr` or `/EN` → not a language, so it redirects to `/uk/fr` or `/uk/EN`, which is
  the "not found" page.
- EC-14-2: Cookies are blocked → the switch still works for the current page; the choice is
  not remembered.
- EC-14-4: Very low screen, such as a phone held sideways → the page scrolls; the button stays
  below the text and never covers it.
- EC-14-3: A key is missing in one file → AC-14-14 fails in CI, so it never reaches users.

## 6. States and data
No database changes. The only stored data is the `razom_lang` cookie.

## 7. Out of scope
- The language in the user's profile and in settings (F-02, F-15). Once a user signs in, the
  profile spec decides how the two work together.
- Emails and server messages in both languages. Spec 01 defines how the server learns the language.
- The real sign-up page (RAZ-18).
- A dark mode.

## 8. Success metrics
- Primary: AC-14-13 passes on dev.
- Guardrail: `/api/health` still answers without a redirect.

# 02 — Profile API

**Status:** ready (v1)
**Depends on:** _core.md, 00-database-connection.md, 01-sign-in.md, 13-event-log.md, 14-languages.md
**API:** docs/api/openapi.yaml 0.5.0 (`getMe`, `updateMe`, `uploadPhoto`, `getPhoto`, `listInterests`)
**Decision note:** /decisions/005-profile-photos.md
**FRS item:** F-02 (FR-02.1 to FR-02.6)
**Jira:** RAZ-20

## 1. Goal
The server stores and checks a person's profile and photo. This spec has no screens; they come in
RAZ-21.

## 2. User stories
- US-02-1: As a new person, I want to save my profile step by step, so that I can finish it later.
- US-02-2: As a user, I want my phone, email and birth date to stay private.
- US-02-3: As a member of a group, I want everyone to have a name, an age and a photo.

## 3. Rules for all endpoints
- All are under `/api/v1/` and need a signed-in account (01-sign-in.md, 4.4): otherwise 401
  `UNAUTHORIZED`, 403 `ACCOUNT_REMOVED` or 503 `SERVICE_UNAVAILABLE`. This is checked first.
- Errors, request language and `Cache-Control: no-store` work as in 01-sign-in.md, section 4. Only a
  photo has another cache rule (section 6).
- If the database fails after the sign-in check: 503 and exactly one log line,
  `Profile request failed`. No log line ever has profile data or the text of an exception.
- "Today" and ages use the date in Europe/Kyiv, from the same clock that tests can set.
- **Age:** full years. A person born on 29 February has their birthday on 1 March in other years.

## 4. The profile
`GET /me` and `PATCH /me` answer 200 with the whole `Profile` of `openapi.yaml`.

- **Complete** means: email, first name, birth date, gender, at least 3 interests and a photo are
  set. `profileComplete` is calculated from them, also in the answer of `/auth/verify`.
- `photoUrl` is `/api/v1/photos/<photo id>` or `null`. `interests` keep the order they were sent in.
- `status` is always `active`, `pausedUntil` `null` and `noShowCount` 0. The no-show spec replaces
  this.
- When a profile becomes complete for the first time, by `PATCH /me` or by the photo, the feature
  calls `logEvent({ name: "profile_completed", userId })` once, after saving. If two requests
  complete it at the same moment, there is still one event.

### 4.1 `PATCH /me`
The body is a JSON object with one or more of the fields below. Fields that are not sent stay as
they are. Other fields are ignored. All or nothing: with any error, nothing is saved.

"Tidied" means: control characters (Unicode Cc) that are not whitespace and lone surrogates are
removed, the text is normalized to Unicode NFC, then every run of whitespace, also line breaks, becomes one space, and spaces at both
ends are removed. A character is one Unicode code point, and lengths are
counted after tidying. Whitespace is what `\s` matches in JavaScript.

| Field | Allowed | Text in `fields` if not |
|---|---|---|
| `firstName` | tidied, 1–50 characters; starts with a letter; only letters of any alphabet (`\p{L}`) and their accents (`\p{M}`), spaces and `'` `’` `ʼ` `-` `.` | `fieldErrors.firstName` |
| `birthDate` | a real date as `YYYY-MM-DD`, not in the future | `fieldErrors.birthDate` |
| | an age of 20 to 45 today, both included | `fieldErrors.age` |
| `gender` | `female` or `male` | `fieldErrors.gender` |
| `email` | the rule of 01-sign-in.md, section 3; saved in lower case | `errors.INVALID_EMAIL` |
| `interests` | a list of 3 to 7 different IDs from section 7 | `fieldErrors.interests` |
| `jobLine` | tidied, at most 80 characters; `null` or an empty text clears it | `fieldErrors.jobLine` |
| `icebreakers` | a list of 0 to 2 answers to different questions from section 7, each `questionId` and `answer`; the answer tidied, 1–120 characters. The list replaces the old one | `fieldErrors.icebreakers` |
| `language` | `uk` or `en` | `errors.VALIDATION_ERROR` |

`null` is allowed only for `jobLine`. A required field can therefore never be emptied, and a
complete profile stays complete.

Checks, in this order:

| # | Situation | Answer |
|---|---|---|
| 1 | Not a JSON object, or none of the fields above | 400 `VALIDATION_ERROR` without `fields` |
| 2 | One or more fields are not allowed | 400 `VALIDATION_ERROR` with `fields`: each wrong field and its text. An age outside 20–45 is reported under `birthDate` too |
| 3 | A birth date is saved already and another one is sent | 409 `BIRTHDATE_LOCKED` |
| 4 | A gender is saved already and another one is sent | 409 `GENDER_LOCKED` |
| 5 | The account signs in by email and another email is sent | 409 `EMAIL_LOCKED` |
| 6 | All good | 200 with the profile |

- Sending the saved birth date, the saved gender or the sign-in email again is not an error and changes nothing. For
  the saved birth date the age is not checked again, so a user who turned 46 has no problem
  (FR-02.2).
- The checks go in order: if a birth date is saved and another one with a wrong age is sent, the answer
  is 400, not 409.
- Two requests at the same moment that change different fields are both saved.
- `language` is only stored here. How the language switch uses it is decided in RAZ-21.
- Two requests that set different birth dates at the same moment: the first one is saved, the other
  gets `BIRTHDATE_LOCKED`.
- The email of a Telegram account is not verified and may be used by another account too.

## 5. `PUT /me/photo`
`multipart/form-data` with one file in the field `photo`. The type is read from the file itself,
never from its name or `Content-Type`.

| # | Situation | Answer |
|---|---|---|
| 1 | Not `multipart/form-data`, or no file in `photo` | 400 `VALIDATION_ERROR` |
| 2 | The file is larger than 4 MB (4,194,304 bytes), or the picture has more than 50 million pixels | 413 `FILE_TOO_LARGE` |
| 3 | Not JPG, PNG or WebP, or the file is damaged | 415 `UNSUPPORTED_FORMAT` |
| 4 | Narrower or lower than 400 px, after turning it upright | 400 `IMAGE_TOO_SMALL` |
| 5 | All good | 200 `{"photoUrl": "/api/v1/photos/<id>"}` |

The server makes a new picture with `sharp`, which becomes a direct dependency: turned upright as
the hidden data says, never enlarged and never cropped, made smaller by the larger one of 1080 ÷ longer
side and 400 ÷ shorter side, both sides rounded with `Math.round` (4000 × 1000 becomes 1600 × 400, and
4000 × 3001 becomes 1080 × 810),
transparent parts white, only the first frame of an animation, JPEG with quality 82. The new file
has no hidden data (EXIF, GPS, XMP, IPTC). The original is never stored.

A new photo replaces the old one in one transaction and gets a new ID. The old address then gives
404.

Vercel itself refuses requests above 4.5 MB with 413 and its own body. The screens must treat every
413 as `FILE_TOO_LARGE`.

## 6. `GET /photos/{id}`
- The owner gets 200 with the JPEG. Everyone else gets 404 `NOT_FOUND`, the same as for an unknown
  ID or a text that is not an ID. Spec 05 (section 5.3) adds the members of the same breakfast.
- Headers: `Content-Type: image/jpeg`, `X-Content-Type-Options: nosniff`,
  `Cache-Control: private, no-cache` and `ETag: "<id>"`. If `If-None-Match` is exactly this ETag, also
  with `W/` in front → 304 without a body. Anything else → 200. Access is checked first, every time.

## 7. Fixed lists
Approved by Valerii (RAZ-19). The IDs live in `src/lib/profile/`, the names in the message files as
`interestGroups.<id>`, `interests.<id>` and `icebreakers.<id>`. An ID is never changed or reused.

`GET /interests` answers 200 with all 30 in this order: `id`, `name` and `group` (the group's name),
in the request language.

| Group | Ukrainian | English |
|---|---|---|
| `active` | Активність | Active |
| `city` | Місто й море | City and sea |
| `food` | Їжа | Food |
| `culture` | Культура | Culture |
| `ideas` | Ідеї та ігри | Ideas and games |

| Group | ID | Ukrainian | English |
|---|---|---|---|
| `active` | `running` | Біг | Running |
| | `kickboxing` | Кікбоксинг | Kickboxing |
| | `yoga` | Йога | Yoga |
| | `cycling` | Велосипед | Cycling |
| | `football` | Футбол | Football |
| | `hiking` | Походи | Hiking |
| `city` | `beach` | Море й пляж | Sea and beach |
| | `travel` | Подорожі | Travel |
| | `sailing` | Сапи й вітрила | SUP and sailing |
| | `photography` | Фотографія | Photography |
| | `animals` | Тварини | Animals |
| | `city_walks` | Прогулянки містом | City walks |
| `food` | `coffee` | Кава | Coffee |
| | `cooking` | Кулінарія | Cooking |
| | `baking` | Випічка | Baking |
| | `wine` | Вино | Wine |
| | `restaurants` | Ресторани | Restaurants |
| | `healthy_food` | Здорове харчування | Healthy food |
| `culture` | `books` | Книги | Books |
| | `movies` | Кіно | Movies |
| | `music` | Музика | Music |
| | `theatre` | Театр | Theatre |
| | `art` | Мистецтво | Art |
| | `history` | Історія | History |
| `ideas` | `startups` | Стартапи | Startups |
| | `design` | Дизайн | Design |
| | `technology` | Технології | Technology |
| | `psychology` | Психологія | Psychology |
| | `languages` | Іноземні мови | Languages |
| | `board_games` | Настільні ігри | Board games |

| Icebreaker ID | Ukrainian | English |
|---|---|---|
| `ideal_saturday` | Ідеальна субота для мене — це… | My ideal Saturday is… |
| `ask_me` | Запитайте мене про… | Ask me about… |
| `lately` | Останнім часом я захоплююся… | Lately I've been into… |
| `best_breakfast` | Найкращий сніданок в Одесі — це… | The best breakfast in Odesa is… |
| `talk_for_hours` | Можу годинами говорити про… | I can talk for hours about… |
| `favorite_place` | Моє улюблене місце в Одесі — це… | My favorite place in Odesa is… |
| `learn_this_year` | Цього року я хочу навчитися… | This year I want to learn… |
| `make_me_laugh` | Мене легко розсмішити, якщо… | It's easy to make me laugh if… |

## 8. Data
One new migration. New columns of `users`:

| Column | Type | Rules |
|---|---|---|
| `first_name` | text | |
| `birth_date` | date | |
| `gender` | text | null, `female` or `male` (database check) |
| `interests` | text[] | not null, empty at first |
| `job_line` | text | |
| `icebreakers` | jsonb | not null, `[]` at first; `[{"questionId", "answer"}]` |
| `language` | text | not null, `uk` at first; `uk` or `en` (database check) |
| `profile_completed_at` | timestamptz | set once, when the profile becomes complete |

New table `photos`:

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | primary key |
| `user_id` | uuid | not null, unique, refers to `users`, deleted together with the user |
| `data` | bytea | not null, the JPEG |
| `created_at` | timestamptz | not null, `now()` |

The sign-in check reads the account often, so it must never load `photos.data`.

## 9. Texts
| Key | Ukrainian | English |
|---|---|---|
| `errors.BIRTHDATE_LOCKED` | Дату народження вже збережено, змінити її не можна. | The birth date is already saved and can't be changed. |
| `errors.GENDER_LOCKED` | Стать уже збережено, змінити її не можна. | The gender is already saved and can't be changed. |
| `errors.EMAIL_LOCKED` | Ви входите за цією адресою, тому змінити її не можна. | You sign in with this email address, so it can't be changed. |
| `errors.IMAGE_TOO_SMALL` | Фото замале. Потрібно щонайменше 400 × 400 пікселів. | The photo is too small. It needs at least 400 × 400 pixels. |
| `errors.FILE_TOO_LARGE` | Фото завелике. Оберіть інше. | The photo is too large. Please choose another one. |
| `errors.UNSUPPORTED_FORMAT` | Не вдалося відкрити це фото. Оберіть JPG, PNG або WebP. | We couldn't open this photo. Please choose a JPG, PNG or WebP. |
| `errors.NOT_FOUND` | Не знайдено. | Not found. |
| `fieldErrors.firstName` | Введіть ім'я: літери, до 50 символів. | Enter your name: letters, up to 50 characters. |
| `fieldErrors.birthDate` | Перевірте дату народження. | Please check the birth date. |
| `fieldErrors.age` | Razom для людей 20–45 років. | Razom is for people aged 20–45. |
| `fieldErrors.gender` | Оберіть стать. | Please choose your gender. |
| `fieldErrors.interests` | Оберіть від 3 до 7 інтересів. | Choose between 3 and 7 interests. |
| `fieldErrors.jobLine` | До 80 символів. | Up to 80 characters. |
| `fieldErrors.icebreakers` | Перевірте відповіді: до 120 символів кожна. | Please check your answers: up to 120 characters each. |

## 10. Acceptance criteria
Automated with PGlite and all migrations, as in 01-sign-in.md, section 9. Test pictures are made in
the test with `sharp`; no photos of real people in the repo.

- AC-02-1 (test): Each endpoint gives 401 without a session, 403 for a removed account and 503
  without a database.
- AC-02-2 (test): A new Telegram account gets a profile with its phone, `null` for the other single
  fields, empty lists, `language` `uk` and `profileComplete` false. A new email account has its email
  and `phone` `null`.
- AC-02-3 (test): Each field of 4.1 is saved with a valid value and returned by `GET /me`; fields
  that were not sent keep their values.
- AC-02-4 (test): `firstName` `  Анна   Марія ` is saved as `Анна Марія`. `Андрій` typed with a separate
  accent (`и` and U+0306) is accepted. `Д'Артаньян`, `Zoë`, `Ян`
  and 50 letters are accepted; an empty text, `   `, 51 letters, `Anna1`, `-Anna`, `a@b.co` and a
  number are refused.
- AC-02-5 (test): With the clock at 27 December 2026, noon in Kyiv, birth dates `2006-12-27` and
  `1980-12-28` are accepted; `2006-12-28` and `1980-12-27` give `fieldErrors.age`; `1993-02-30`,
  `14.05.1993`, `2027-01-01` and an empty text give `fieldErrors.birthDate`. With the clock at 26
  December 2026 22:30 UTC, `2006-12-27` is accepted.
- AC-02-6 (test): Birth date `2004-02-29`: refused with the clock on 28 February 2024, accepted on 29
  February 2024. Birth date `2005-02-28`: accepted on 28 February 2025. A person born `1980-02-29` is
  still 45 on 28 February 2026 and accepted, and 46 on 1 March 2026 and refused.
- AC-02-7 (test): After the birth date is saved, another one gives 409 and changes nothing, also not
  the other fields in the same request. The same one gives 200, also when the person is 46. Two
  different dates sent with `Promise.all` give one 200 and one 409.
  Two different fields sent with `Promise.all` are both saved. PGlite runs these one after the
  other, so the tests prove only the final state; the lock on the user's row is checked in review.
  The same birth date alone in the request gives 200, and another date with a wrong age gives 400.
- AC-02-7b (test): After the gender is saved, the other one gives 409 `GENDER_LOCKED` and changes nothing, also not
  the other fields in the same request. The same one gives 200. Both genders sent with `Promise.all` give one 200
  and one 409. With another birth date and another gender in one request the answer is `BIRTHDATE_LOCKED`.
- AC-02-8 (test): An email account gets 409 for another email and 200 for its own in capital letters.
  A Telegram account can change its email, also to one that another account uses.
- AC-02-9 (test): 3 and 7 interests are accepted in the order sent; 2, 8, a repeated ID, an unknown ID
  and `null` are refused.
- AC-02-10 (test): `jobLine` with 80 characters is accepted, 81 refused; `null` and `  ` clear it.
- AC-02-11 (test): Icebreakers: 0, 1 and 2 answers are accepted and replace the old ones; 3 answers,
  the same question twice, an unknown question, an empty answer and 121 characters are refused. A line
  break in an answer becomes a space.
- AC-02-12 (test): Several wrong fields come back together in `fields`, with the texts of section 9 in
  Ukrainian and with `Accept-Language: en` in English, and nothing is saved, also not the correct fields. `[]`, `{}`, `{"age": 30}` and text that is not JSON
  give 400 without `fields`. `null` is refused for every field except `jobLine`.
- AC-02-13 (test): `profileComplete` becomes true only when the last of the six parts is set, tried
  once with the photo last and once with the interests last. `/auth/verify` then also says true.
- AC-02-14 (test): `profile_completed` is recorded once: not again after later changes, and once when
  the last two parts arrive with `Promise.all`. If saving the event fails, the answer is still 200.
- AC-02-15 (test): JPG, PNG and WebP are accepted, also with a wrong file name and `Content-Type`. A
  GIF, a PDF, a text file and a JPG cut in half give 415.
- AC-02-16 (test): A 3000 × 2000 picture becomes a 1080 × 720 JPEG; 600 × 500 keeps its size; 400 × 400
  is accepted; 399 × 800 gives `IMAGE_TOO_SMALL`. A file of 4,194,304 bytes and a
  picture of exactly 50 million pixels are accepted; one byte more, or one row of pixels more, gives
  413. A blank PNG is small enough for the pixel test.
- AC-02-17 (test): A JPG with GPS data and the EXIF orientation 6 comes out upright, without EXIF, XMP
  or IPTC. A transparent pixel comes out white (each color at least 253). A CMYK JPG comes out
  as RGB, and an animated WebP as its first frame.
- AC-02-18 (test): A new photo gets a new address and the old address gives 404. There is one row per
  user, and deleting the user deletes it.
- AC-02-19 (test): `GET /photos/{id}` gives the owner the picture with the headers of section 6, and
  304 with the right `If-None-Match`. Another account, an unknown ID and `abc` give the same 404, also
  with `If-None-Match`.
- AC-02-20 (test): `GET /interests` gives the 30 interests of section 7 in this order, in Ukrainian
  and English. Every ID of section 7 has a text in both languages.
- AC-02-21 (test): When the database fails after the sign-in check, each endpoint except `/interests`
  gives 503 and logs one line, exactly `Profile request failed`. The answers 200, 304, 400, 404,
  409, 413 and 415 log nothing.
- AC-02-22 (test): The check of who is signed in does not read `photos.data`: none of its
  SQL statements names the table `photos`.
- AC-02-23 (manual): After the merge, Neon shows the new columns and the empty `photos` table, the
  existing accounts are still there, and signing in on dev still works.

## 11. Edge cases
- EC-02-1: Somebody uploads a picture without a face, or of someone else → accepted; other users can
  report it (F-11).
- EC-02-2: The email has a typo → reminders don't arrive. The person sees the address in step 1 of
  the profile and can change it. Accepted for the MVP.
- EC-02-3: A user turns 46 → nothing changes (FR-02.2). Covered by AC-02-7.
- EC-02-4: Two photos are uploaded at the same moment → the last one saved stays; one row (AC-02-18).
- EC-02-5: The person chose the wrong birth date or gender → support corrects it by hand (FR-02.3). The gender is
  locked because the group rules depend on it: at most 3 women and 3 men (`_core.md`, section 4).
- EC-02-18: An account saved its gender before this rule existed → it is locked too, no migration is needed.

## 12. States
| Profile | Becomes | When |
|---|---|---|
| not complete | complete | the last of the six parts is saved |
| complete | — | it stays complete |

## 13. Out of scope
- Screens, and shrinking the photo in the browser (RAZ-21).
- Showing a profile to other users (matching spec).
- Checking the email address of Telegram accounts, and looking at photos before others see them.
- Pauses, no-shows and deleting an account.

## 14. Success metrics
- Primary: AC-02-23 passes after the merge.
- After launch: 100 completed profiles in 8 weeks (BRD O2), measured by `profile_completed`.
- Guardrail: signing in works as before.

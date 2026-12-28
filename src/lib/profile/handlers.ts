import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { photos, users } from "@/db/schema";
import { authenticate, type SignedInUser } from "@/lib/auth";
import { resolveDeps, requireDb, type AuthDeps, type Db } from "@/lib/auth/deps";
import {
  ApiError,
  failureResponse,
  jsonResponse,
  requestLanguage,
} from "@/lib/auth/http";
import { getTranslator } from "@/i18n/messages";
import type { Locale } from "@/i18n/config";
import { findPhotoId, isProfileComplete, LOG_PROFILE_FAILED, photoUrl } from "./complete";
import { checkBirthDate, validateChanges, type Changes } from "./fields";
import { MAX_BYTES, makeProfileJpeg } from "./image";
import { INTERESTS } from "./lists";
import { now } from "@/lib/auth/clock";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type Row = SignedInUser;

/** Keys are built from IDs, so they cannot be checked at compile time. */
const translator = (locale: Locale) => getTranslator(locale) as unknown as (key: string) => string;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The sign-in check first (401, 403, 503), then the handler. Failures log one fixed line. */
async function guarded(
  request: Request,
  rawDeps: AuthDeps | undefined,
  run: (ctx: { deps: ReturnType<typeof resolveDeps>; locale: Locale; user: Row; db: Db }) => Promise<Response>,
): Promise<Response> {
  const deps = resolveDeps(rawDeps);
  const locale = requestLanguage(request);
  const auth = await authenticate(request, deps);
  if (!auth.ok) return failureResponse(new ApiError(auth.error), locale, deps.log);
  try {
    // The database is opened only when a handler uses it.
    return await run({
      deps,
      locale,
      user: auth.user,
      get db() {
        return requireDb(deps);
      },
    });
  } catch (error) {
    return failureResponse(error, locale, deps.log, LOG_PROFILE_FAILED);
  }
}

function profileJson(user: Row, photoId: string | null, complete: boolean) {
  return {
    id: user.id,
    signInMethod: user.signInMethod,
    phone: user.phone,
    email: user.email,
    firstName: user.firstName,
    birthDate: user.birthDate,
    gender: user.gender,
    interests: user.interests,
    photoUrl: photoUrl(photoId),
    jobLine: user.jobLine,
    icebreakers: user.icebreakers,
    language: user.language,
    profileComplete: complete,
    // The no-show spec replaces these three.
    status: "active",
    pausedUntil: null,
    noShowCount: 0,
  };
}

/** Locks the user's row. The lock is held until the transaction ends. */
async function lockUser(tx: Tx, userId: string): Promise<Row> {
  const [row] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
  if (!row) throw new Error("account missing");
  return row;
}

/**
 * Inside the transaction, after the change: sets `profile_completed_at` the first time the
 * profile is complete. Returns true only for that one request.
 */
async function markCompleted(tx: Tx, user: Row, photoId: string | null): Promise<boolean> {
  if (user.profileCompletedAt !== null || !isProfileComplete(user, photoId !== null)) return false;
  await tx.update(users).set({ profileCompletedAt: now() }).where(eq(users.id, user.id));
  return true;
}

async function announce(deps: ReturnType<typeof resolveDeps>, userId: string) {
  try {
    await deps.logEvent({ name: "profile_completed", userId });
  } catch {
    // The answer does not depend on the event.
  }
}

/** GET /api/v1/me (spec 02, section 4). */
export function handleGetMe(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, async ({ user, db }) => {
    const photoId = await findPhotoId(db, user.id);
    return jsonResponse(profileJson(user, photoId, isProfileComplete(user, photoId !== null)));
  });
}

/** PATCH /api/v1/me (spec 02, section 4.1). */
export function handleUpdateMe(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, async ({ deps, locale, user: signedIn, db }) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      throw new ApiError("VALIDATION_ERROR");
    }
    // 1. Not a JSON object, or none of the fields
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new ApiError("VALIDATION_ERROR");
    const input = body as Record<string, unknown>;
    const { changes, problems, birthDateOk } = validateChanges(input);
    if (problems.length === 0 && Object.keys(changes).length === 0) throw new ApiError("VALIDATION_ERROR");

    const t = translator(locale);
    const toFields = (list: { field: string; key: string }[]) =>
      Object.fromEntries(list.map((p) => [p.field, t(p.key)]));

    const outcome = await db.transaction(async (tx) => {
      const user = await lockUser(tx, signedIn.id);
      const all = [...problems];

      // The birth date that is saved already is not checked for age again (FR-02.2).
      const sameDate = changes.birthDate !== undefined && changes.birthDate === user.birthDate;
      if (birthDateOk && !sameDate && checkBirthDate(changes.birthDate) === "age") {
        all.push({ field: "birthDate", key: "fieldErrors.age" });
      }
      // 2. Not allowed fields
      if (all.length > 0) throw new ApiError("VALIDATION_ERROR", { fields: toFields(all) });
      // 3. Another birth date than the saved one
      if (changes.birthDate !== undefined && user.birthDate !== null && !sameDate) {
        throw new ApiError("BIRTHDATE_LOCKED");
      }
      // 4. Another gender than the saved one
      if (changes.gender !== undefined && user.gender !== null && changes.gender !== user.gender) {
        throw new ApiError("GENDER_LOCKED");
      }
      // 5. Another email for an account that signs in by email
      if (user.signInMethod === "email" && changes.email !== undefined && changes.email !== user.email) {
        throw new ApiError("EMAIL_LOCKED");
      }

      const set: Partial<typeof users.$inferInsert> = {};
      const keys = Object.keys(changes) as (keyof Changes)[];
      for (const key of keys) {
        if (key === "birthDate" && sameDate) continue;
        if (key === "email" && changes.email === user.email) continue;
        (set as Record<string, unknown>)[key] = changes[key];
      }
      let updated = user;
      if (Object.keys(set).length > 0) {
        [updated] = await tx.update(users).set(set).where(eq(users.id, user.id)).returning();
      }
      const photoId = await findPhotoId(tx, user.id);
      const justCompleted = await markCompleted(tx, updated, photoId);
      return { user: updated, photoId, justCompleted };
    });

    if (outcome.justCompleted) await announce(deps, outcome.user.id);
    return jsonResponse(
      profileJson(outcome.user, outcome.photoId, isProfileComplete(outcome.user, outcome.photoId !== null)),
    );
  });
}

/** PUT /api/v1/me/photo (spec 02, section 5). */
export function handleUploadPhoto(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, async ({ deps, user: signedIn, db }) => {
    if (!/^multipart\/form-data\b/i.test(request.headers.get("content-type") ?? "")) {
      throw new ApiError("VALIDATION_ERROR");
    }
    let file: File | undefined;
    try {
      const form = await request.formData();
      // Several files in `photo`: the first one counts.
      file = form.getAll("photo").find((v): v is File => typeof v !== "string");
    } catch {
      throw new ApiError("VALIDATION_ERROR");
    }
    if (!file) throw new ApiError("VALIDATION_ERROR");
    // Cheap check first, so a large file is never read into memory.
    if (file.size > MAX_BYTES) throw new ApiError("FILE_TOO_LARGE");

    const jpeg = await makeProfileJpeg(Buffer.from(await file.arrayBuffer()));
    const id = randomUUID();

    const outcome = await db.transaction(async (tx) => {
      const user = await lockUser(tx, signedIn.id);
      // One row per user: a new photo replaces the old one and gets a new ID.
      await tx.delete(photos).where(eq(photos.userId, user.id));
      await tx.insert(photos).values({ id, userId: user.id, data: jpeg, createdAt: now() });
      return { user, justCompleted: await markCompleted(tx, user, id) };
    });

    if (outcome.justCompleted) await announce(deps, outcome.user.id);
    return jsonResponse({ photoUrl: photoUrl(id) });
  });
}

const notFound = (locale: Locale) => failureResponse(new ApiError("NOT_FOUND"), locale, () => {});

/** GET /api/v1/photos/{id} (spec 02, section 6). */
export function handleGetPhoto(request: Request, id: string, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, async ({ locale, user, db }) => {
    if (!UUID.test(id)) return notFound(locale);
    const photoId = id.toLowerCase();
    // Access is checked first, every time: only the owner can see it.
    const [owned] = await db
      .select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.id, photoId), eq(photos.userId, user.id)))
      .limit(1);
    if (!owned) return notFound(locale);

    const headers = {
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-cache",
      ETag: `"${photoId}"`,
    };
    const match = request.headers.get("if-none-match");
    if (match === `"${photoId}"` || match === `W/"${photoId}"`) {
      return new Response(null, { status: 304, headers });
    }
    const [row] = await db
      .select({ data: photos.data })
      .from(photos)
      .where(and(eq(photos.id, photoId), eq(photos.userId, user.id)))
      .limit(1);
    if (!row) return notFound(locale); // replaced in the meantime
    return new Response(new Uint8Array(row.data), {
      status: 200,
      headers: { ...headers, "Content-Type": "image/jpeg" },
    });
  });
}

/** GET /api/v1/interests (spec 02, section 7). */
export function handleListInterests(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  return guarded(request, rawDeps, async ({ locale }) => {
    const t = translator(locale);
    return jsonResponse(
      INTERESTS.map((i) => ({
        id: i.id,
        name: t(`interests.${i.id}`),
        group: t(`interestGroups.${i.group}`),
      })),
    );
  });
}

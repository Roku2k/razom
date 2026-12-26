import { and, eq, gt } from "drizzle-orm";
import { sessions, users } from "@/db/schema";
import { now } from "./clock";
import { clearedSessionCookie, readSessionCookie } from "./cookie";
import { hashToken } from "./crypto";
import { resolveDeps, requireDb, type AuthDeps } from "./deps";
import {
  ApiError,
  failureResponse,
  noContent,
  requestLanguage,
  type ErrorCode,
} from "./http";

const HEADER = /^bearer ([A-Za-z0-9_-]{43})$/i;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

export type SignedInUser = typeof users.$inferSelect;

export type AuthResult =
  | { ok: true; user: SignedInUser; tokenHash: string }
  | { ok: false; error: Extract<ErrorCode, "UNAUTHORIZED" | "ACCOUNT_REMOVED" | "SERVICE_UNAVAILABLE"> };

/**
 * Who is signed in (spec 01, section 4.4). For all later endpoints. The account is read from
 * the database every time, so a removal works at once. `allowRemoved` is for sign-out only.
 */
export async function authenticate(
  request: Request,
  rawDeps?: AuthDeps,
  options: { allowRemoved?: boolean } = {},
): Promise<AuthResult> {
  // The header wins if the request has one, right or wrong. Only without it the cookie is used.
  const header = request.headers.get("authorization");
  let token: string | null;
  if (header !== null) {
    token = HEADER.exec(header)?.[1] ?? null;
  } else {
    const fromCookie = readSessionCookie(request.headers.get("cookie"));
    token = fromCookie !== null && TOKEN.test(fromCookie) ? fromCookie : null;
  }
  return authenticateToken(token, rawDeps, options);
}

/** Who owns this token (43 base64url characters), or `UNAUTHORIZED` for null. */
export async function authenticateToken(
  token: string | null,
  rawDeps?: AuthDeps,
  options: { allowRemoved?: boolean } = {},
): Promise<AuthResult> {
  const deps = resolveDeps(rawDeps);
  if (token === null || !TOKEN.test(token)) return { ok: false, error: "UNAUTHORIZED" };
  try {
    const db = requireDb(deps);
    const tokenHash = hashToken(token);
    const [row] = await db
      .select({ user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now())))
      .limit(1);
    if (!row) return { ok: false, error: "UNAUTHORIZED" };
    if (row.user.removedAt && !options.allowRemoved) return { ok: false, error: "ACCOUNT_REMOVED" };
    return { ok: true, user: row.user, tokenHash };
  } catch (error) {
    failureResponse(error, "uk", deps.log); // logs the one fixed line
    return { ok: false, error: "SERVICE_UNAVAILABLE" };
  }
}

/** POST /api/v1/auth/logout (spec 01, section 4.3). */
export async function handleLogout(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  const deps = resolveDeps(rawDeps);
  const locale = requestLanguage(request);
  const result = await authenticate(request, deps, { allowRemoved: true });
  if (!result.ok) {
    const response = failureResponse(new ApiError(result.error), locale, deps.log);
    // The cookie goes with 401, but stays with 503.
    if (result.error === "UNAUTHORIZED") response.headers.append("Set-Cookie", clearedSessionCookie());
    return response;
  }
  try {
    await requireDb(deps).delete(sessions).where(eq(sessions.tokenHash, result.tokenHash));
    const response = noContent();
    response.headers.append("Set-Cookie", clearedSessionCookie());
    return response;
  } catch (error) {
    return failureResponse(error, locale, deps.log);
  }
}

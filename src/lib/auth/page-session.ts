import { cookies } from "next/headers";
import { connection } from "next/server";
import { SESSION_COOKIE } from "./cookie";
import type { AuthDeps } from "./deps";
import { authenticateToken, type AuthResult } from "./session";

/**
 * Who is signed in, for a page (spec 01-sign-in-screens, section 4). Reads the cookie of the
 * current request, so it can only be called while rendering for a request.
 */
export async function currentSession(deps?: AuthDeps): Promise<AuthResult> {
  await connection();
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? null;
  return authenticateToken(token, deps);
}

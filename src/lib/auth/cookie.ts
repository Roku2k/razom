/** The cookie that keeps the person signed in (spec 01-sign-in-screens, section 3). */
export const SESSION_COOKIE = "razom_session";

const PROPERTIES = "Path=/; HttpOnly; Secure; SameSite=Lax";

/** The `Set-Cookie` text for a new session. `maxAge` is in seconds. */
export function sessionCookie(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${token}; ${PROPERTIES}; Max-Age=${maxAge}`;
}

/** The `Set-Cookie` text that deletes the cookie: empty, `Max-Age=0`, the same other properties. */
export function clearedSessionCookie(): string {
  return `${SESSION_COOKIE}=; ${PROPERTIES}; Max-Age=0`;
}

/** The value of the session cookie in a `Cookie` header, or null. */
export function readSessionCookie(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    if (part.slice(0, index).trim() === SESSION_COOKIE) return part.slice(index + 1).trim();
  }
  return null;
}

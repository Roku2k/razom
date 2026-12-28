import type { Locale } from "@/i18n/config";
import { resolveDeps, requireDb, type AuthDeps, type Db } from "./deps";
import { ApiError, failureResponse, requestLanguage } from "./http";
import { authenticate, type SignedInUser } from "./session";

export type GuardedContext = {
  deps: ReturnType<typeof resolveDeps>;
  locale: Locale;
  user: SignedInUser;
  db: Db;
};

/** The sign-in check first (401, 403, 503), then the handler. Failures log the one fixed line. */
export async function guarded(
  request: Request,
  rawDeps: AuthDeps | undefined,
  failedLine: string,
  run: (ctx: GuardedContext) => Promise<Response>,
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
    return failureResponse(error, locale, deps.log, failedLine);
  }
}

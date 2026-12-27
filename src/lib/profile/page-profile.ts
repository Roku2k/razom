import { resolveDeps, requireDb } from "@/lib/auth/deps";
import { currentSession } from "@/lib/auth/page-session";
import type { AuthResult, SignedInUser } from "@/lib/auth/session";
import { findPhotoId, LOG_PROFILE_FAILED, photoUrl } from "./complete";

export type PageProfile =
  | { ok: true; user: SignedInUser; photoUrl: string | null }
  | Extract<AuthResult, { ok: false }>;

/** The signed-in account and its photo address, for a page. Never reads the photo itself. */
export async function currentProfile(): Promise<PageProfile> {
  const session = await currentSession();
  if (!session.ok) return session;
  const deps = resolveDeps();
  try {
    const photoId = await findPhotoId(requireDb(deps), session.user.id);
    return { ok: true, user: session.user, photoUrl: photoUrl(photoId) };
  } catch {
    deps.log(LOG_PROFILE_FAILED);
    return { ok: false, error: "SERVICE_UNAVAILABLE" };
  }
}

import type { Locale } from "@/i18n/config";
import { requestJson } from "@/lib/request";
import type { Changes } from "./fields";
import { clearKept } from "./kept-values";

/** Spec 02-profile-screens, sections 4 and 5.3: no answer in this time counts as no connection. */
export const SAVE_TIMEOUT_MS = 20_000;
export const PHOTO_TIMEOUT_MS = 60_000;

export type ProfileAnswer = {
  status: number;
  /** The error's code, if the answer has one. */
  code: string | null;
  /** The texts of a 400 with `fields`, otherwise null. */
  fields: Record<string, string> | null;
  photoUrl: string | null;
};

async function call(url: string, init: RequestInit, timeoutMs: number): Promise<ProfileAnswer | null> {
  const answer = await requestJson(url, init, timeoutMs);
  if (!answer) return null;
  const { status, json, error } = answer;
  // Nobody is signed in any more, so nothing typed stays in the browser (section 5.4).
  if (status === 401 || status === 403) clearKept();
  const { fields } = error;
  return {
    status,
    code: typeof error.code === "string" ? error.code : null,
    fields: fields && typeof fields === "object" ? (fields as Record<string, string>) : null,
    photoUrl: typeof json.photoUrl === "string" ? json.photoUrl : null,
  };
}

/** `PATCH /me`. Returns null for no connection or no answer in 20 seconds. */
export function saveProfile(lang: Locale, changes: Changes): Promise<ProfileAnswer | null> {
  return call(
    "/api/v1/me",
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", "Accept-Language": lang },
      body: JSON.stringify(changes),
    },
    SAVE_TIMEOUT_MS,
  );
}

/** `PUT /me/photo`. Returns null for no connection or no answer in 60 seconds. */
export function sendPhoto(lang: Locale, photo: Blob): Promise<ProfileAnswer | null> {
  const body = new FormData();
  body.append("photo", photo, "photo.jpg");
  return call("/api/v1/me/photo", { method: "PUT", headers: { "Accept-Language": lang }, body }, PHOTO_TIMEOUT_MS);
}

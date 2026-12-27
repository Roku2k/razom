import { eq } from "drizzle-orm";
import { sessions, users } from "@/db/schema";
import { generateToken, hashToken } from "@/lib/auth/crypto";
import type { AuthDeps } from "@/lib/auth/deps";
import type { Json, TestDb } from "@/lib/auth/test-helpers";
import {
  handleGetMe,
  handleGetPhoto,
  handleListInterests,
  handleUpdateMe,
  handleUploadPhoto,
} from "./index";

/** A user with a session that lasts for ever (the test clock may be anywhere). */
export async function createUser(
  test: TestDb,
  options: { method?: "telegram" | "email"; address?: string; removed?: boolean } = {},
) {
  const method = options.method ?? "telegram";
  const address = options.address ?? (method === "telegram" ? "+380501234567" : "name@example.com");
  const [user] = await test.db
    .insert(users)
    .values({
      signInMethod: method,
      phone: method === "telegram" ? address : null,
      email: method === "email" ? address : null,
      removedAt: options.removed ? new Date(0) : null,
    })
    .returning();
  const token = generateToken();
  await test.db
    .insert(sessions)
    .values({ tokenHash: hashToken(token), userId: user.id, expiresAt: new Date(Date.UTC(2100, 0, 1)) });
  return { id: user.id, token };
}

export const removeUser = (test: TestDb, id: string) =>
  test.db.update(users).set({ removedAt: new Date() }).where(eq(users.id, id));

const URL = "http://localhost/api/v1";

export function headers(token?: string, extra: Record<string, string> = {}): Record<string, string> {
  return { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra };
}

export const getMe = (deps: AuthDeps, token?: string, extra?: Record<string, string>) =>
  handleGetMe(new Request(`${URL}/me`, { headers: headers(token, extra) }), deps);

export const patchMe = (deps: AuthDeps, token: string | undefined, body: unknown, extra?: Record<string, string>) =>
  handleUpdateMe(
    new Request(`${URL}/me`, {
      method: "PATCH",
      headers: headers(token, { "content-type": "application/json", ...extra }),
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    deps,
  );

export const putPhoto = (deps: AuthDeps, token: string | undefined, file?: Uint8Array, name = "photo.jpg") => {
  const form = new FormData();
  if (file) form.append("photo", new File([file as BlobPart], name, { type: "image/png" }));
  return handleUploadPhoto(new Request(`${URL}/me/photo`, { method: "PUT", headers: headers(token), body: form }), deps);
};

export const getPhoto = (deps: AuthDeps, token: string | undefined, id: string, extra?: Record<string, string>) =>
  handleGetPhoto(new Request(`${URL}/photos/${id}`, { headers: headers(token, extra) }), id, deps);

export const listInterests = (deps: AuthDeps, token?: string, extra?: Record<string, string>) =>
  handleListInterests(new Request(`${URL}/interests`, { headers: headers(token, extra) }), deps);

export const json = async (res: Response) => (await res.json()) as Json;

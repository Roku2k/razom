import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { breakfasts, memberships, photos, users } from "@/db/schema";
import { setClock } from "@/lib/auth/clock";
import type { AuthDeps } from "@/lib/auth/deps";
import type { TestDb } from "@/lib/auth/test-helpers";
import { createUser, headers } from "@/lib/profile/test-helpers";
import { handleConfirm, handleGetBreakfast, handleJoin, handleLeave, handleListMyBreakfasts } from "./index";

const URL = "http://localhost/api/v1";

/** Sets the clock to a Kyiv time. The offset is part of the text: `+02:00` in winter, `+03:00` in summer. */
export const clockAt = (iso: string) => setClock(() => new Date(iso));

let phone = 0;

/** A user with a complete profile and a session. */
export async function person(
  test: TestDb,
  gender: "female" | "male" = "female",
  options: { interests?: string[]; firstName?: string; photo?: boolean } = {},
) {
  phone += 1;
  const user = await createUser(test, { address: `+38050${String(phone).padStart(7, "0")}` });
  await test.db
    .update(users)
    .set({
      firstName: options.firstName ?? "Олена",
      birthDate: "1993-05-14",
      gender,
      email: `person${phone}@example.com`,
      interests: options.interests ?? ["coffee", "books", "yoga"],
    })
    .where(eq(users.id, user.id));
  const photoId = randomUUID();
  if (options.photo !== false) {
    await test.db.insert(photos).values({ id: photoId, userId: user.id, data: Buffer.from("jpeg") });
  }
  return { ...user, photoId, gender };
}

export type TestPerson = Awaited<ReturnType<typeof person>>;

export const SATURDAY = "2027-01-09T09:00:00Z";
export const SUNDAY = "2027-01-10T09:00:00Z";

export async function addMember(test: TestDb, breakfastId: string, userId: string, status = "joined", joinedAt = new Date(0)) {
  const id = randomUUID();
  await test.db.insert(memberships).values({ id, breakfastId, userId, status, joinedAt });
  return id;
}

/** A breakfast with these members, inserted directly. */
export async function breakfast(
  test: TestDb,
  startsAt: string,
  members: { id: string }[] = [],
  options: { id?: string; status?: string; createdAt?: Date } = {},
) {
  const id = options.id ?? randomUUID();
  await test.db
    .insert(breakfasts)
    .values({ id, startsAt: new Date(startsAt), status: options.status, createdAt: options.createdAt ?? new Date(0) });
  for (const member of members) await addMember(test, id, member.id);
  return id;
}

/** Three more members who confirmed, so that the breakfast passes the checks of spec 07. */
export async function addConfirmed(test: TestDb, breakfastId: string) {
  const people = [await person(test, "female"), await person(test, "female"), await person(test, "male")];
  for (const p of people) await addMember(test, breakfastId, p.id, "confirmed");
  return people;
}

export const setStatus = (test: TestDb, userId: string, status: string) =>
  test.db.update(memberships).set({ status }).where(eq(memberships.userId, userId));

type Extra = Record<string, string>;

export const join = (deps: AuthDeps, token?: string, extra?: Extra) =>
  handleJoin(new Request(`${URL}/breakfasts/join`, { method: "POST", headers: headers(token, extra) }), deps);

export const getBreakfast = (deps: AuthDeps, token: string | undefined, id: string, extra?: Extra) =>
  handleGetBreakfast(new Request(`${URL}/breakfasts/${id}`, { headers: headers(token, extra) }), id, deps);

export const listMine = (deps: AuthDeps, token?: string, extra?: Extra) =>
  handleListMyBreakfasts(new Request(`${URL}/me/breakfasts`, { headers: headers(token, extra) }), deps);

export const confirm = (deps: AuthDeps, token: string | undefined, id: string, extra?: Extra) =>
  handleConfirm(new Request(`${URL}/breakfasts/${id}/confirm`, { method: "POST", headers: headers(token, extra) }), id, deps);

/** `body` is sent as it is; undefined sends none. */
export const leave = (deps: AuthDeps, token: string | undefined, id: string, body?: string, extra?: Extra) =>
  handleLeave(new Request(`${URL}/breakfasts/${id}/leave`, { method: "POST", headers: headers(token, extra), body }), id, deps);

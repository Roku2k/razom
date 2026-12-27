import { and, desc, eq, lte, sql } from "drizzle-orm";
import { sessions, signInCodes, users } from "@/db/schema";
import { now } from "./clock";
import { sessionCookie } from "./cookie";
import { generateToken, hashCode, hashToken, sameHash } from "./crypto";
import { resolveDeps, requireDb, requireSecret, type AuthDeps, type Db } from "./deps";
import { ApiError, failureResponse, jsonResponse, requestLanguage, type ErrorCode } from "./http";
import { profileComplete } from "@/lib/profile/complete";
import { isFourDigits, normalizeAddress, pickFlow, readBody, type Flow } from "./validate";

export const CODE_LIFETIME_MS = 120_000;
export const MAX_WRONG_ATTEMPTS = 5;
export const SESSION_SECONDS = 30 * 24 * 3600;

type Outcome =
  | { ok: true; token: string; userId: string; isNewUser: boolean; profileComplete: boolean }
  | { ok: false; code: ErrorCode; attemptsLeft?: number };

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function findUser(tx: Tx, flow: Flow, address: string) {
  const match =
    flow === "telegram"
      ? and(eq(users.signInMethod, "telegram"), eq(users.phone, address))
      : and(eq(users.signInMethod, "email"), eq(users.email, address));
  const [user] = await tx.select().from(users).where(match).limit(1);
  return user;
}

/** POST /api/v1/auth/verify (spec 01, section 4.2). */
export async function handleVerifyCode(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  const deps = resolveDeps(rawDeps);
  const locale = requestLanguage(request);
  try {
    const body = await readBody(request);
    const flow = pickFlow(body);
    if (!isFourDigits(body.code)) throw new ApiError("VALIDATION_ERROR");
    const submitted = body.code;
    const { address } = normalizeAddress(flow, body);

    const db = requireDb(deps);
    const secret = requireSecret();
    const current = now();
    const token = generateToken();

    // One transaction under a lock for this address, so parallel requests are counted one by one.
    const outcome = await db.transaction(async (tx): Promise<Outcome> => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`sign-in:${flow}:${address}`}, 0))`,
      );
      const [row] = await tx
        .select()
        .from(signInCodes)
        .where(
          and(
            eq(signInCodes.method, flow),
            eq(signInCodes.address, address),
            eq(signInCodes.status, "sent"),
          ),
        )
        .orderBy(desc(signInCodes.createdAt))
        .limit(1);
      if (
        !row ||
        row.usedAt !== null ||
        current.getTime() - row.createdAt.getTime() >= CODE_LIFETIME_MS
      ) {
        return { ok: false, code: "CODE_EXPIRED" };
      }
      if (row.wrongAttempts >= MAX_WRONG_ATTEMPTS) return { ok: false, code: "TOO_MANY_ATTEMPTS" };

      if (!sameHash(row.codeHash, hashCode(secret, row.id, submitted))) {
        const attempts = row.wrongAttempts + 1;
        await tx
          .update(signInCodes)
          .set({ wrongAttempts: attempts })
          .where(eq(signInCodes.id, row.id));
        if (attempts >= MAX_WRONG_ATTEMPTS) return { ok: false, code: "TOO_MANY_ATTEMPTS" };
        return { ok: false, code: "INVALID_CODE", attemptsLeft: MAX_WRONG_ATTEMPTS - attempts };
      }

      await tx.update(signInCodes).set({ usedAt: current }).where(eq(signInCodes.id, row.id));

      let user = await findUser(tx, flow, address);
      if (user?.removedAt) return { ok: false, code: "ACCOUNT_REMOVED" };

      await tx.delete(sessions).where(lte(sessions.expiresAt, current));

      let isNewUser = false;
      if (!user) {
        const [created] = await tx
          .insert(users)
          .values({
            signInMethod: flow,
            phone: flow === "telegram" ? address : null,
            email: flow === "email" ? address : null,
            createdAt: current,
          })
          .onConflictDoNothing()
          .returning();
        if (created) {
          user = created;
          isNewUser = true;
        } else {
          // Another request created the account in the meantime: use it.
          user = await findUser(tx, flow, address);
          if (!user) throw new Error("account missing");
          if (user.removedAt) return { ok: false, code: "ACCOUNT_REMOVED" };
        }
      }

      await tx.insert(sessions).values({
        tokenHash: hashToken(token),
        userId: user.id,
        createdAt: current,
        expiresAt: new Date(current.getTime() + SESSION_SECONDS * 1000),
      });
      return { ok: true, token, userId: user.id, isNewUser, profileComplete: await profileComplete(tx, user) };
    });

    if (!outcome.ok) {
      throw new ApiError(
        outcome.code,
        outcome.attemptsLeft === undefined ? {} : { attemptsLeft: outcome.attemptsLeft },
      );
    }
    // After the answer is decided and saved, outside the transaction. Never throws.
    await deps.logEvent({ name: "code_verified", userId: outcome.userId });
    const response = jsonResponse({
      accessToken: outcome.token,
      expiresIn: SESSION_SECONDS,
      isNewUser: outcome.isNewUser,
      profileComplete: outcome.profileComplete,
    });
    response.headers.append("Set-Cookie", sessionCookie(outcome.token, SESSION_SECONDS));
    return response;
  } catch (error) {
    return failureResponse(error, locale, deps.log);
  }
}

import { randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { signInCodes } from "@/db/schema";
import { now } from "./clock";
import { generateCode, hashCode, hashIp } from "./crypto";
import { resolveDeps, requireDb, requireSecret, type AuthDeps } from "./deps";
import { ApiError, failureResponse, jsonResponse, requestLanguage } from "./http";
import { flowKey, sendEmail, sendTelegram } from "./send";
import { testCodeFor } from "./test-sign-in";
import { normalizeAddress, pickFlow, readBody } from "./validate";

const SEC = 1000;
const HOUR = 3600 * SEC;
const DAY = 24 * HOUR;

/** [window, most codes allowed] for one flow and address. */
const ADDRESS_LIMITS: [number, number][] = [
  [60 * SEC, 1],
  [HOUR, 5],
  [DAY, 10],
];
const IP_LIMIT: [number, number] = [HOUR, 30];

/** Milliseconds until the N-th newest code leaves the window; 0 if the limit is not reached. */
function waitMs(createdMs: number[], nowMs: number, [windowMs, max]: [number, number]): number {
  const inWindow = createdMs.filter((t) => nowMs - t < windowMs).sort((a, b) => b - a);
  if (inWindow.length < max) return 0;
  return inWindow[max - 1] + windowMs - nowMs;
}

function clientIp(request: Request): string | null {
  const first = request.headers.get("x-forwarded-for")?.split(",")[0]?.replace(/\s/g, "");
  return first || null;
}

/** POST /api/v1/auth/code (spec 01, section 4.1). */
export async function handleRequestCode(request: Request, rawDeps?: AuthDeps): Promise<Response> {
  const deps = resolveDeps(rawDeps);
  const locale = requestLanguage(request);
  try {
    const body = await readBody(request);
    const flow = pickFlow(body);
    const { address } = normalizeAddress(flow, body);

    const db = requireDb(deps);
    const secret = requireSecret();
    // On dev, a test address gets a fixed code and nothing is sent (spec 00-test-sign-in).
    const testCode = testCodeFor({ flow, address });
    if (testCode === null) flowKey(flow);

    const current = now();
    const nowMs = current.getTime();
    const ip = clientIp(request);
    const ipHash = ip ? hashIp(secret, ip) : null;
    const code = testCode ?? generateCode();
    const id = randomUUID();

    // One transaction: lock, clean up, check the limits and save the row before sending.
    const retryAfter = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`sign-in:${flow}:${address}`}, 0))`,
      );
      // Second lock, always after the address lock, so the IP limit is counted one by one.
      if (ipHash) {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`sign-in-ip:${ipHash}`}, 0))`);
      }
      await tx.delete(signInCodes).where(lt(signInCodes.createdAt, new Date(nowMs - DAY)));

      const mine = await tx
        .select({ createdAt: signInCodes.createdAt })
        .from(signInCodes)
        .where(
          and(
            eq(signInCodes.method, flow),
            eq(signInCodes.address, address),
            inArray(signInCodes.status, ["sending", "sent"]),
            gt(signInCodes.createdAt, new Date(nowMs - DAY)),
          ),
        )
        .orderBy(desc(signInCodes.createdAt));
      const waits = ADDRESS_LIMITS.map((limit) =>
        waitMs(
          mine.map((r) => r.createdAt.getTime()),
          nowMs,
          limit,
        ),
      );
      if (ipHash) {
        const fromIp = await tx
          .select({ createdAt: signInCodes.createdAt })
          .from(signInCodes)
          .where(
            and(eq(signInCodes.ipHash, ipHash), gt(signInCodes.createdAt, new Date(nowMs - HOUR))),
          );
        waits.push(
          waitMs(
            fromIp.map((r) => r.createdAt.getTime()),
            nowMs,
            IP_LIMIT,
          ),
        );
      }
      const longest = Math.max(...waits);
      if (longest > 0) return Math.ceil(longest / SEC);

      await tx.insert(signInCodes).values({
        id,
        method: flow,
        address,
        codeHash: hashCode(secret, id, code),
        ipHash,
        status: "sending",
        createdAt: current,
      });
      return 0;
    });
    if (retryAfter > 0) throw new ApiError("TOO_MANY_REQUESTS", { retryAfter });

    // Sending happens outside the transaction, so other addresses are not held up.
    try {
      if (testCode !== null) {
        // Counts as sent.
      } else if (flow === "telegram") await sendTelegram(deps.fetch, deps.log, address, code);
      else await sendEmail(deps.fetch, deps.log, locale, address, code);
    } catch (error) {
      try {
        await db.update(signInCodes).set({ status: "failed" }).where(eq(signInCodes.id, id));
      } catch {
        // The row stays "sending" and counts for the limits. The answer is the same.
      }
      throw error;
    }
    await db.update(signInCodes).set({ status: "sent" }).where(eq(signInCodes.id, id));
    return jsonResponse({ expiresIn: 120, resendAfter: 60 });
  } catch (error) {
    return failureResponse(error, locale, deps.log);
  }
}

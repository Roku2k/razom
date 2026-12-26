/** Helpers for the screen tests: a fake `fetch` and a fake clock. Not used by the app. */
import { act } from "@testing-library/react";
import { vi } from "vitest";

export type Reply = { status: number; body?: unknown } | "hang" | "fail";
export type Call = {
  path: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
};

export const START = Date.UTC(2027, 0, 1);

/** The last reply of a path is repeated for every further call. */
export function fakeFetch(routes: Record<string, Reply[]>) {
  const calls: Call[] = [];
  const queues = Object.fromEntries(Object.entries(routes).map(([k, v]) => [k, [...v]]));
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const path = String(url).replace("/api/v1/auth/", "");
    calls.push({
      path,
      headers: { ...(init?.headers as Record<string, string>) },
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null,
    });
    const queue = queues[path] ?? [{ status: 503 }];
    const reply = queue.length > 1 ? queue.shift()! : queue[0];
    if (reply === "hang") return new Promise<Response>(() => {});
    if (reply === "fail") throw new TypeError("no connection");
    return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
      status: reply.status,
    });
  });
  return { fn, calls, count: (path: string) => calls.filter((c) => c.path === path).length };
}

export const SENT: Reply = { status: 200, body: { expiresIn: 120, resendAfter: 60 } };
export const failure = (status: number, code: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  body: { error: { code, message: "ignored", ...extra } },
});

/** Lets pending promises finish. */
export async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

/** Moves the fake clock, running the timers on the way. */
export async function advance(seconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
  });
}

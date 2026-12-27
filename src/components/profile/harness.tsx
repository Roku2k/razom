/** Helpers for the tests of the profile screens: a fake `fetch` and a fake clock. Not used by the app. */
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { messages } from "@/i18n/messages";
import type { AboutProfile } from "./about-step";

export type Lang = "uk" | "en";
export type Reply = { status: number; body?: unknown } | "hang" | "fail";
export type Call = { method: string; url: string; headers: Record<string, string>; body: unknown };

export const langs = ["uk", "en"] as const;
/** 27 December 2026, noon in Kyiv. */
export const START = Date.UTC(2026, 11, 27, 10);
export const KEPT = "razom.profileAbout";

/** A new account with nothing saved. */
export const EMPTY: AboutProfile = {
  id: "account-1",
  firstName: null,
  birthDate: null,
  gender: null,
  email: null,
  photoUrl: null,
  finished: false,
};
/** A new account that already has the photo, which step 1 needs. */
export const NEW: AboutProfile = { ...EMPTY, photoUrl: "/api/v1/photos/p0" };
export const SAVED: AboutProfile = {
  ...NEW,
  firstName: "Olena",
  birthDate: "1993-05-14",
  gender: "female",
  email: "olena@example.com",
  photoUrl: "/api/v1/photos/p1",
  finished: true,
};

export const failure = (status: number, code: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  body: { error: { code, message: "ignored", ...extra } },
});

export function setup() {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.setSystemTime(START);
  vi.stubGlobal("jest", { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  window.sessionStorage.clear();
  return userEvent.setup({ delay: null, applyAccept: false });
}

/** Every request gets the next reply; the last one is repeated. */
export function fakeApi(...replies: Reply[]) {
  const calls: Call[] = [];
  const queue = [...replies];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        method: String(init.method),
        url,
        headers: { ...(init.headers as Record<string, string>) },
        body: init.body instanceof FormData ? init.body : JSON.parse(String(init.body)),
      });
      const reply = queue.length > 1 ? queue.shift()! : queue[0];
      if (reply === "hang") return new Promise<Response>(() => {});
      if (reply === "fail") throw new TypeError("no connection");
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), { status: reply.status });
    }),
  );
  return calls;
}

export async function advance(seconds: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
  });
}
export const flush = () => advance(0);

export const text = (lang: Lang) => messages[lang];
export const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
export const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
export const alerts = () => screen.queryAllByRole("alert").map((el) => el.textContent);
export const errorOf = (el: HTMLElement) =>
  (el.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id))
    .find((e) => e?.getAttribute("role") === "alert")?.textContent;

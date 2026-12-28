// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

import { advance, alerts, button, failure, flush, langs, setup, text, type Lang, type Reply } from "@/components/profile/harness";
import { navigate } from "@/lib/navigate";
import { JoinButton } from "./join-button";

let user: UserEvent;
beforeEach(() => {
  user = setup();
  vi.mocked(navigate).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Like `fakeApi` of the profile, but for a request without a body. */
function api(...replies: Reply[]) {
  const mock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => {
    const reply = replies.length > 1 ? replies.shift()! : replies[0];
    if (reply === "hang") return new Promise<Response>(() => {});
    if (reply === "fail") throw new TypeError("no connection");
    return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status });
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}
const show = (lang: Lang = "en", week: string | null = null) => render(<JoinButton lang={lang} nextAvailableWeek={week} />);
const tap = async (name: string) => {
  await user.click(button(name));
  await flush();
};
const limit = (week: string) => failure(409, "WEEKLY_LIMIT_REACHED", { nextAvailableWeek: week });

describe("the Join button", () => {
  for (const lang of langs) {
    it(`AC-05-35: tapped twice it sends one POST in ${lang} and shows that it is working`, async () => {
      const mock = api("hang");
      const t = text(lang).home;
      show(lang);
      await user.dblClick(button(t.join));
      await flush();
      expect(button(t.joining).disabled).toBe(true);
      expect(mock.mock.calls).toHaveLength(1);
      const [url, init] = mock.mock.calls[0];
      expect([url, init.method, init.headers, init.body]).toEqual([
        "/api/v1/breakfasts/join",
        "POST",
        { "Accept-Language": lang },
        undefined,
      ]);
    });
  }

  const opens: [string, Reply, string][] = [
    ["201", { status: 201 }, "/en/group"],
    ["409 ALREADY_JOINED", failure(409, "ALREADY_JOINED"), "/en/group"],
    ["422 PROFILE_INCOMPLETE", failure(422, "PROFILE_INCOMPLETE"), "/en/home"],
    ["401", failure(401, "UNAUTHORIZED"), "/en/sign-up"],
    ["403", failure(403, "ACCOUNT_REMOVED"), "/en/sign-up"],
  ];
  for (const [name, reply, page] of opens) {
    it(`AC-05-36: ${name} opens ${page}, and the button stays locked`, async () => {
      api(reply);
      show();
      await tap(text("en").home.join);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(page);
      expect(button(text("en").home.joining).disabled).toBe(true);
    });
  }

  const dates: [Lang, string, string][] = [
    ["uk", "2027-01-16", "11 січня"],
    ["en", "2027-01-16", "11 January"],
    ["uk", "2027-04-03", "29 березня"],
    ["en", "2027-04-03", "29 March"],
    ["uk", "2027-01-02", "28 грудня"],
  ];
  for (const [lang, week, date] of dates) {
    it(`AC-05-36: 409 WEEKLY_LIMIT_REACHED with ${week} shows ${date} (${lang})`, async () => {
      const mock = api(limit(week));
      const t = text(lang).home;
      show(lang);
      await tap(t.join);
      const hint = screen.getByRole("status");
      expect(hint.textContent).toBe(t.joinAgain.replace("{date}", date));
      expect(button(t.join).getAttribute("aria-disabled")).toBe("true");
      expect(button(t.join).getAttribute("aria-describedby")).toBe(hint.id);
      expect(alerts()).toEqual([]);
      await tap(t.join);
      expect(mock).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    });
  }

  const failures: [string, Reply][] = [
    ["500", { status: 500 }],
    ["503", failure(503, "SERVICE_UNAVAILABLE")],
    ["a 409 with another code", failure(409, "NEW_CODE")],
    ["no connection", "fail"],
  ];
  for (const [name, reply] of failures) {
    it(`AC-05-36: ${name} shows the general error, and the next tap works`, async () => {
      api(reply, { status: 201 });
      const t = text("en");
      show();
      await tap(t.home.join);
      expect(alerts()).toEqual([t.errors.SERVICE_UNAVAILABLE]);
      await tap(t.home.join);
      expect(alerts()).toEqual([]);
      expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/group");
    });
  }

  it("AC-05-36: with no answer the error comes after 20 seconds, not before", async () => {
    api("hang");
    const t = text("en");
    show();
    await tap(t.home.join);
    await advance(19.999);
    expect(alerts()).toEqual([]);
    await advance(0.001);
    expect(alerts()).toEqual([t.errors.SERVICE_UNAVAILABLE]);
    expect(button(t.home.join).disabled).toBe(false);
  });

  it("AC-05-36b: a page that opens with the limit reached has the grey button, which sends nothing", async () => {
    const mock = api({ status: 201 });
    const t = text("uk").home;
    show("uk", "2027-01-16");
    const hint = screen.getByText(t.joinAgain.replace("{date}", "11 січня"));
    expect(hint.getAttribute("role")).toBeNull();
    expect(button(t.join).getAttribute("aria-disabled")).toBe("true");
    expect(button(t.join).getAttribute("aria-describedby")).toBe(hint.id);
    await tap(t.join);
    expect(mock).not.toHaveBeenCalled();
  });

  it("writes nothing to the console, whatever the answer is", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m));
    for (const reply of [{ status: 201 }, limit("2027-01-16"), { status: 500 }, "fail"] as Reply[]) {
      api(reply);
      show();
      await tap(text("en").home.join);
      cleanup();
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

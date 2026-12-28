// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

import { advance, alerts, button, failure, flush, langs, setup, text, type Lang, type Reply } from "@/components/profile/harness";
import { navigate, reload } from "@/lib/navigate";
import { ConfirmButton } from "./confirm-button";
import { LeavePage } from "./leave-page";

let user: UserEvent;
beforeEach(() => {
  user = setup();
  vi.mocked(navigate).mockReset();
  vi.mocked(reload).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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
const sent = (mock: ReturnType<typeof api>) => mock.mock.calls.map(([, init]) => init.body);
const tap = async (name: string) => {
  await user.click(button(name));
  await flush();
};
const quiet = () => (["log", "info", "warn", "error"] as const).map((m) => vi.spyOn(console, m));

/** The rows that both tables have. */
const leaving: [string, Reply, string][] = [
  ["404", failure(404, "NOT_FOUND"), "/en/home"],
  ["403 NOT_A_MEMBER", failure(403, "NOT_A_MEMBER"), "/en/home"],
  ["409 BREAKFAST_CANCELLED", failure(409, "BREAKFAST_CANCELLED"), "/en/home"],
  ["401", failure(401, "UNAUTHORIZED"), "/en/sign-up"],
  ["403 ACCOUNT_REMOVED", failure(403, "ACCOUNT_REMOVED"), "/en/sign-up"],
];
const failures: [string, Reply][] = [
  ["500", { status: 500 }],
  ["503", failure(503, "SERVICE_UNAVAILABLE")],
  ["a 409 with another code", failure(409, "NEW_CODE")],
  ["no connection", "fail"],
];

describe("the confirm button on the group page", () => {
  const show = (lang: Lang = "en") => render(<ConfirmButton lang={lang} breakfastId="b1" />);

  for (const lang of langs) {
    it(`AC-06-13: tapped twice it sends one POST and shows that it is working (${lang})`, async () => {
      const mock = api("hang");
      show(lang);
      await user.dblClick(button(text(lang).group.confirm));
      await flush();
      expect(button(text(lang).group.confirming).disabled).toBe(true);
      expect(mock.mock.calls).toHaveLength(1);
      const [url, init] = mock.mock.calls[0];
      expect([url, init.method, init.headers, init.body]).toEqual([
        "/api/v1/breakfasts/b1/confirm",
        "POST",
        { "Accept-Language": lang },
        undefined,
      ]);
    });
  }

  const again: [string, Reply, string][] = [
    ["200", { status: 200 }, "/en/group"],
    ["409 ALREADY_CONFIRMED", failure(409, "ALREADY_CONFIRMED"), "/en/group"],
    ["409 CONFIRM_CLOSED", failure(409, "CONFIRM_CLOSED"), "/en/group"],
  ];
  for (const [name, reply, page] of [...again, ...leaving]) {
    it(`AC-06-14: ${name} opens ${page}`, async () => {
      api(reply);
      show();
      await tap(text("en").group.confirm);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(page);
      expect(button(text("en").group.confirming).disabled).toBe(true);
    });
  }

  for (const [name, reply] of failures) {
    it(`AC-06-14: ${name} shows the general error, and the next tap works`, async () => {
      const logged = quiet();
      api(reply, { status: 200 });
      show();
      await tap(text("en").group.confirm);
      expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
      await tap(text("en").group.confirm);
      expect(alerts()).toEqual([]);
      expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/group");
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    });
  }

  it("AC-06-14: with no answer the error comes after 20 seconds, not before", async () => {
    api("hang");
    show();
    await tap(text("en").group.confirm);
    await advance(19.999);
    expect(alerts()).toEqual([]);
    await advance(0.001);
    expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
    expect(button(text("en").group.confirm).disabled).toBe(false);
  });
});

describe("the leave page", () => {
  const show = (lang: Lang = "en", late = false) =>
    render(
      <LeavePage lang={lang} breakfastId="b1" start="Saturday 9 January, 11:00" late={late} joinAgain={lang === "uk" ? "11 січня" : "11 January"} />,
    );
  const ok = (noShowRecorded: boolean): Reply => ({ status: 200, body: { noShowRecorded, status: "active", pausedUntil: null } });

  for (const lang of langs) {
    for (const late of [false, true]) {
      it(`AC-06-19: tapped twice it sends one POST with ${late ? "acceptNoShow" : "{}"} (${lang})`, async () => {
        const mock = api("hang");
        const t = text(lang).leave;
        show(lang, late);
        expect(screen.queryByText(t.noShow) !== null).toBe(late);
        expect(screen.queryByText(t.free) !== null).toBe(!late);
        expect(alerts()).toEqual([]);
        await user.dblClick(button(t.confirm));
        await flush();
        expect(button(t.leaving).disabled).toBe(true);
        expect(mock.mock.calls).toHaveLength(1);
        const [url, init] = mock.mock.calls[0];
        expect([url, init.method, init.headers, init.body]).toEqual([
          "/api/v1/breakfasts/b1/leave",
          "POST",
          { "Accept-Language": lang, "Content-Type": "application/json" },
          late ? '{"acceptNoShow":true}' : "{}",
        ]);
      });

      it(`AC-06-20: 200 shows that the person left, ${late ? "with" : "without"} a no-show (${lang})`, async () => {
        api(ok(late));
        const { leave: t, menu } = text(lang);
        show(lang, late);
        await tap(t.confirm);
        const title = screen.getByRole("heading", { level: 1 });
        expect(title.textContent).toBe(t.done);
        expect(document.activeElement).toBe(title);
        expect(screen.getByText(late ? t.doneNoShow : t.doneFree)).toBeTruthy();
        expect(screen.getByText(t.week.replace("{date}", lang === "uk" ? "11 січня" : "11 January"))).toBeTruthy();
        expect(screen.getByRole("link", { name: t.toHome }).getAttribute("href")).toBe(`/${lang}/home`);
        expect(screen.getByRole("link", { name: menu.group }).getAttribute("aria-disabled")).toBe("true");
        for (const gone of [t.title, t.quiet, t.stay, t.free, t.noShow]) expect(screen.queryByText(gone)).toBeNull();
        expect(navigate).not.toHaveBeenCalled();
      });
    }
  }

  it("AC-06-20: 409 NO_SHOW_WARNING shows the warning, and only the next tap leaves", async () => {
    const mock = api(failure(409, "NO_SHOW_WARNING"), ok(true));
    const t = text("en").leave;
    show();
    await tap(t.confirm);
    expect(alerts()).toEqual([t.noShow]);
    expect(screen.queryByText(t.free)).toBeNull();
    await tap(t.confirm);
    expect(sent(mock)).toEqual(["{}", '{"acceptNoShow":true}']);
    expect(screen.getByText(t.doneNoShow)).toBeTruthy();
  });

  const toGroup: [string, Reply, string][] = ["ALREADY_STARTED", "CANNOT_LEAVE_AFTER_ARRIVAL"].map((code) => [
    `409 ${code}`,
    failure(409, code),
    "/en/group",
  ]);
  for (const [name, reply, page] of [...leaving, ...toGroup]) {
    it(`AC-06-20: ${name} opens ${page}`, async () => {
      api(reply);
      show();
      await tap(text("en").leave.confirm);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(page);
      expect(button(text("en").leave.leaving).disabled).toBe(true);
    });
  }

  for (const [name, reply] of failures) {
    it(`AC-06-20: ${name} shows the general error, and the next tap works`, async () => {
      const logged = quiet();
      const mock = api(reply, ok(false));
      show();
      await tap(text("en").leave.confirm);
      expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
      await tap(text("en").leave.confirm);
      expect(sent(mock)).toEqual(["{}", "{}"]);
      expect(screen.getByText(text("en").leave.doneFree)).toBeTruthy();
      for (const spy of logged) expect(spy).not.toHaveBeenCalled();
    });
  }

  it("AC-06-20: with no answer the error comes after 20 seconds, not before", async () => {
    api("hang");
    show();
    await tap(text("en").leave.confirm);
    await advance(19.999);
    expect(alerts()).toEqual([]);
    await advance(0.001);
    expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
  });

  it("AC-06-21: the browser's back button loads the page again, and Group is marked", () => {
    show();
    expect(screen.getByRole("link", { name: text("en").menu.group }).getAttribute("aria-current")).toBe("page");
    const pageshow = (persisted: boolean) => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
    pageshow(false);
    expect(reload).not.toHaveBeenCalled();
    pageshow(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

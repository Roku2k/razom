// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

vi.mock("@/lib/profile/prepare-photo", () => ({ preparePhoto: vi.fn(async () => new Blob(["x"], { type: "image/jpeg" })) }));

import { navigate } from "@/lib/navigate";
import { AboutStep } from "./about-step";
import { IcebreakersStep } from "./icebreakers-step";
import { InterestsStep } from "./interests-step";
import { LanguageSync } from "./language-sync";
import { advance, alerts, button, errorOf, failure, fakeApi, field, flush, langs, NEW, SAVED, setup, text, type Lang, type Reply } from "./harness";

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

/** Each step with values that are allowed, its main button and a field with its error. */
const steps = [
  {
    name: "step 1",
    show: (lang: Lang) => render(<AboutStep lang={lang} profile={SAVED} />),
    submit: (lang: Lang) => text(lang).profile.continue,
    next: "profile/interests",
    field: "firstName",
    element: () => field(text("en").profile.firstName) as HTMLElement,
  },
  {
    name: "step 2",
    show: (lang: Lang) => render(<InterestsStep lang={lang} saved={["art", "books", "wine"]} />),
    submit: (lang: Lang) => text(lang).profile.continue,
    next: "profile/icebreakers",
    field: "interests",
    element: () => screen.getByRole("group", { name: text("en").profile.interestsTitle }),
  },
  {
    name: "step 3",
    show: (lang: Lang) => render(<IcebreakersStep lang={lang} jobLine="Teacher" icebreakers={[]} />),
    submit: (lang: Lang) => text(lang).profile.done,
    next: "account",
    field: "jobLine",
    element: () => field(text("en").profile.jobLabel) as HTMLElement,
  },
];

describe("AC-02-37: the answers of PATCH /me", () => {
  for (const step of steps) {
    async function press(lang: Lang, ...replies: Reply[]) {
      const calls = fakeApi(...replies);
      step.show(lang);
      await user.click(button(step.submit(lang)));
      await flush();
      return calls;
    }

    for (const lang of langs) {
      it(`AC-02-37: ${step.name}, 200 opens the next page; Accept-Language is ${lang}`, async () => {
        const calls = await press(lang, { status: 200, body: {} });
        expect(calls).toHaveLength(1);
        expect(calls[0].headers["Accept-Language"]).toBe(lang);
        expect(navigate).toHaveBeenCalledExactlyOnceWith(`/${lang}/${step.next}`);
      });
    }

    it(`AC-02-37: ${step.name}, 400 with fields shows each text under its field, which gets the focus`, async () => {
      await press("en", failure(400, "VALIDATION_ERROR", { fields: { [step.field]: "from the API" } }));
      expect(alerts()).toEqual(["from the API"]);
      expect(errorOf(step.element())).toBe("from the API");
      expect(document.activeElement).toBe(step.element());
      expect(navigate).not.toHaveBeenCalled();
    });

    for (const [status, code] of [[401, "UNAUTHORIZED"], [403, "ACCOUNT_REMOVED"]] as const) {
      it(`AC-02-37: ${step.name}, ${status} opens /en/sign-up`, async () => {
        await press("en", failure(status, code));
        expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/sign-up");
      });
    }

    const others: [string, Reply, number][] = [
      ["400 without fields", failure(400, "VALIDATION_ERROR"), 0],
      ["400 with only an unknown field", failure(400, "VALIDATION_ERROR", { fields: { language: "x" } }), 0],
      ["500", { status: 500 }, 0],
      ["503", failure(503, "SERVICE_UNAVAILABLE"), 0],
      ["no connection", "fail", 0],
      ["no answer in 20 seconds", "hang", 20],
    ];
    for (const [name, reply, wait] of others) {
      it(`AC-02-37: ${step.name}, ${name} shows SERVICE_UNAVAILABLE above the button, which works again`, async () => {
        await press("en", reply);
        if (wait) await advance(wait);
        expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
        const main = button(step.submit("en"));
        expect(main.disabled).toBe(false);
        expect(screen.getByRole("alert").compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      });
    }

    it(`AC-02-37: ${step.name}, while saving a second press sends nothing and nothing can be used`, async () => {
      const calls = await press("en", "hang");
      const saving = button(text("en").profile.saving);
      expect(saving.disabled).toBe(true);
      await user.click(saving);
      fireEvent.submit(document.querySelector("form")!);
      expect(calls).toHaveLength(1);
      expect(button(text("en").profile.back).disabled).toBe(true);
      expect(document.querySelector("fieldset")!.disabled).toBe(true);
    });
  }

  it("AC-02-37: step 1, 409 GENDER_LOCKED shows its text under the buttons", async () => {
    fakeApi(failure(409, "GENDER_LOCKED"));
    const t = text("en").profile;
    render(<AboutStep lang="en" profile={{ ...SAVED, gender: null }} />);
    await user.click(button(t.male));
    await user.click(button(t.continue));
    await flush();
    expect(alerts()).toEqual([text("en").errors.GENDER_LOCKED]);
    expect(errorOf(screen.getByRole("group", { name: t.gender }))).toBe(text("en").errors.GENDER_LOCKED);
    expect(document.activeElement).toBe(button(t.female));
  });

  for (const [code, label] of [["BIRTHDATE_LOCKED", "birthDate"], ["EMAIL_LOCKED", "email"]] as const) {
    it(`AC-02-37: step 1, 409 ${code} shows its text under the field`, async () => {
      fakeApi(failure(409, code));
      const t = text("en").profile;
      render(<AboutStep lang="en" profile={{ ...SAVED, birthDate: null }} />);
      await user.type(field(t.birthDate), "14051993");
      await user.click(button(t.continue));
      await user.click(button(t.checkYes));
      await flush();
      expect(alerts()).toEqual([text("en").errors[code]]);
      expect(errorOf(field(t[label]))).toBe(text("en").errors[code]);
      expect(document.activeElement).toBe(field(t[label]));
    });
  }
});

describe("AC-02-58: fields that are not on the page", () => {
  async function answer(fields: Record<string, string>) {
    fakeApi(failure(400, "VALIDATION_ERROR", { fields }));
    render(<AboutStep lang="en" profile={SAVED} />);
    await user.click(button(text("en").profile.continue));
    await flush();
  }

  it("AC-02-58: with another wrong field they are ignored", async () => {
    await answer({ nickname: "not here", firstName: "first name text" });
    expect(alerts()).toEqual(["first name text"]);
    expect(document.activeElement).toBe(field(text("en").profile.firstName));
  });

  it("AC-02-58: alone they give the general error", async () => {
    await answer({ nickname: "not here" });
    expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
  });
});

describe("AC-02-60: colors", () => {
  it("AC-02-60: globals.css has the two new colors", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/--sun:\s*#FFC42E;/i);
    expect(css).toMatch(/--sun-soft:\s*#FFF8E6;/i);
  });
});

describe("AC-02-48: the language of the page", () => {
  it("AC-02-48: another saved language sends one PATCH", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    const view = render(<LanguageSync lang="en" saved="uk" />);
    view.rerender(<LanguageSync lang="en" saved="uk" />);
    await flush();
    expect(calls).toEqual([
      expect.objectContaining({ method: "PATCH", url: "/api/v1/me", body: { language: "en" } }),
    ]);
    expect(calls[0].headers["Accept-Language"]).toBe("en");
  });

  it("AC-02-48: the same saved language sends nothing", async () => {
    const calls = fakeApi({ status: 200 });
    render(<LanguageSync lang="en" saved="en" />);
    await flush();
    expect(calls).toHaveLength(0);
  });

  for (const reply of [{ status: 401 }, { status: 503 }, "fail"] as Reply[]) {
    it(`AC-02-48: the page stays as it is after ${typeof reply === "string" ? reply : reply.status}`, async () => {
      fakeApi(reply);
      const { container } = render(<LanguageSync lang="en" saved="uk" />);
      await flush();
      expect(container.innerHTML).toBe("");
      expect(navigate).not.toHaveBeenCalled();
    });
  }
});

describe("AC-02-56: nothing private leaves the page", () => {
  it("AC-02-56: no address and no console call contains profile data, also with a 400 and a 500", async () => {
    const methods = Object.keys(console).filter(
      (k) => typeof console[k as "log"] === "function",
    ) as "log"[];
    const spies = methods.map((k) => vi.spyOn(console, k).mockImplementation((() => {}) as never));
    const t = text("en").profile;
    const addresses: string[] = [window.location.href];
    const replies: Reply[] = [failure(400, "VALIDATION_ERROR", { fields: { firstName: "a", interests: "b", jobLine: "c" } }), { status: 500 }, { status: 200, body: {} }];
    const urls: string[] = [];
    async function saveThreeTimes(press: () => Promise<void>) {
      const calls = fakeApi(...replies);
      for (let i = 0; i < 3; i++) {
        await press();
        await flush();
        addresses.push(window.location.href);
      }
      expect(calls).toHaveLength(3);
      urls.push(...calls.map((c) => c.url));
      cleanup();
    }

    render(<AboutStep lang="en" profile={NEW} />);
    await user.type(field(t.firstName), "Zorianna");
    await user.type(field(t.birthDate), "14.05.1993");
    await user.click(button(t.female));
    await user.type(field(t.email), "zq7@example.com");
    await saveThreeTimes(async () => {
      await user.click(button(t.continue));
      await user.click(button(t.checkYes));
    });
    render(<InterestsStep lang="en" saved={["art", "books", "wine"]} />);
    await saveThreeTimes(() => user.click(button(t.continue)));
    render(<IcebreakersStep lang="en" jobLine={null} icebreakers={[]} />);
    await user.type(field(t.jobLabel), "Qwertyjob");
    await user.type(document.querySelector("textarea")!, "Zxcvbnanswer");
    await saveThreeTimes(() => user.click(button(t.done)));

    expect(vi.mocked(navigate)).toHaveBeenCalledTimes(3);
    const seen = JSON.stringify([addresses, urls, vi.mocked(navigate).mock.calls, spies.flatMap((s) => s.mock.calls.map((c) => c.map(String)))]);
    for (const secret of ["Zorianna", "14.05.1993", "14051993", "1993-05-14", "zq7@example.com", "zq7%40", "Qwertyjob", "Zxcvbnanswer"]) {
      expect(seen).not.toContain(secret);
    }
  });
});

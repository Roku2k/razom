// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/navigate", () => ({ navigate: vi.fn(), reload: vi.fn() }));

vi.mock("@/lib/profile/prepare-photo", () => ({ preparePhoto: vi.fn() }));

import { navigate } from "@/lib/navigate";
import { preparePhoto } from "@/lib/profile/prepare-photo";
import { SignOutButton } from "@/components/sign-in/sign-out-button";
import { AboutStep, type AboutProfile } from "./about-step";
import { advance, alerts, button, EMPTY, errorOf, failure, fakeApi, field, flush, KEPT, langs, NEW, SAVED, setup, text, type Lang, type Reply } from "./harness";

let user: UserEvent;
const EMAIL_ACCOUNT: AboutProfile = { id: "account-2", firstName: null, birthDate: null, gender: null, photoUrl: "/api/v1/photos/p0", finished: false };

beforeEach(() => {
  user = setup();
  vi.mocked(navigate).mockReset();
  vi.mocked(preparePhoto).mockReset().mockResolvedValue(new Blob(["jpeg"], { type: "image/jpeg" }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function show(profile: AboutProfile = NEW, lang: Lang = "en") {
  render(<AboutStep lang={lang} profile={profile} />);
  return text(lang).profile;
}
async function fill(t: ReturnType<typeof show>, over: { date?: string; email?: string | null } = {}) {
  await user.type(field(t.firstName), "Olena");
  await user.type(field(t.birthDate), over.date ?? "14.05.1993");
  await user.click(button(t.female));
  if (over.email !== null) await user.type(field(t.email), over.email ?? "olena@example.com");
}
const photoInput = () => document.querySelector<HTMLInputElement>("input[type=file]")!;
const picture = () => new File(["original"], "IMG.jpg", { type: "image/jpeg" });
const dialog = () => screen.queryByRole("dialog");

describe("the fields", () => {
  it("AC-02-32: a Telegram account sees its saved values, and the saved birth date cannot be changed or sent", async () => {
    const t = show(SAVED);
    expect(field(t.firstName).value).toBe("Olena");
    expect(field(t.birthDate).value).toBe("14.05.1993");
    expect(field(t.birthDate).readOnly).toBe(true);
    expect(screen.getByText(t.birthDateLocked)).toBeTruthy();
    expect(screen.queryByText(t.birthDateHint)).toBeNull();
    expect(button(t.female).getAttribute("aria-pressed")).toBe("true");
    expect([button(t.female).disabled, button(t.male).disabled]).toEqual([true, true]);
    expect(screen.getByText(t.genderLocked)).toBeTruthy();
    expect(screen.queryByText(t.genderHint)).toBeNull();
    expect(field(t.email).value).toBe("olena@example.com");
    expect((screen.getByAltText(t.photoAlt) as HTMLImageElement).getAttribute("src")).toBe("/api/v1/photos/p1");
    const calls = fakeApi({ status: 200, body: {} });
    await user.click(button(t.continue));
    await flush();
    expect(calls[0].body).toEqual({ firstName: "Olena", email: "olena@example.com" });
  });

  it("AC-02-32: without a saved gender the buttons work and the hint is shown", async () => {
    const t = show();
    expect(screen.getByText(t.genderHint)).toBeTruthy();
    await user.click(button(t.female));
    await user.click(button(t.male));
    expect(button(t.male).getAttribute("aria-pressed")).toBe("true");
    expect(button(t.female).getAttribute("aria-pressed")).toBe("false");
  });

  it("AC-02-32: an email account has no email field", () => {
    const t = show(EMAIL_ACCOUNT);
    expect(screen.queryByLabelText(t.email)).toBeNull();
    expect(screen.getByText(t.birthDateHint)).toBeTruthy();
  });

  for (const typed of ["14051993", "14.05.1993", "14.5.1993", "a1-4051993", "140519937"]) {
    it(`AC-02-33: typing ${typed} shows 14.05.1993 and PATCH gets 1993-05-14`, async () => {
      const calls = fakeApi({ status: 200, body: {} });
      const t = show();
      await fill(t, { date: typed });
      expect(field(t.birthDate).value).toBe("14.05.1993");
      await user.click(button(t.continue));
      await user.click(button(t.checkYes));
      await flush();
      expect(calls[0].body).toMatchObject({ birthDate: "1993-05-14" });
    });
  }

  it("AC-02-33: from 14.05, Backspace gives 14.0 and then 14", async () => {
    const t = show();
    await user.type(field(t.birthDate), "1405");
    expect(field(t.birthDate).value).toBe("14.05");
    await user.keyboard("{Backspace}");
    expect(field(t.birthDate).value).toBe("14.0");
    await user.keyboard("{Backspace}");
    expect(field(t.birthDate).value).toBe("14");
  });
});

describe("AC-02-33: changing the birth date in the middle", () => {
  type Do = { key: string } | { paste: string };
  /** `|` is the cursor, `[` and `]` are the ends of the selection. */
  const rows: [string, ...[Do, string][]][] = [
    ["14|.05.1993", [{ key: "{Backspace}" }, "1|0.51.993"], [{ key: "5" }, "15|.05.1993"]],
    ["14.05|.1993", [{ key: "{Backspace}" }, "14.0|1.993"], [{ key: "6" }, "14.06|.1993"]],
    ["14.05.1993|", [{ key: "{Backspace}" }, "14.05.199|"], [{ key: "4" }, "14.05.1994|"]],
    ["14.|05.1993", [{ key: "{Backspace}" }, "14|.05.1993"]],
    ["14|.05.1993", [{ key: "{Delete}" }, "14.|05.1993"]],
    ["14.|05.1993", [{ key: "{Delete}" }, "14|.51.993"]],
    ["14.[05].1993", [{ key: "12" }, "14.12|.1993"]],
    ["14.[05].1993", [{ key: "a" }, "14|.19.93"]],
    ["14|.05.1993", [{ key: "9" }, "14|.05.1993"]],
    ["1|4.05.1993", [{ key: "." }, "1|4.05.1993"]],
    ["1|0.51.993", [{ paste: "5" }, "15|.05.1993"]],
    ["[01.02.1990]", [{ paste: "14.5.1993" }, "14.05.1993|"]],
    ["[01.02.1990]", [{ paste: "1405199312" }, "14.05.1993|"]],
    ["|05.19.93", [{ paste: "5." }, "5|0.51.993"]],
    ["1|4.05.1993", [{ paste: "5." }, "1|4.05.1993"]],
    ["14.05.1|93", [{ paste: "9." }, "14.05.19|93"]],
    ["1|", [{ key: "." }, "01|"]],
    ["14.5|", [{ key: "." }, "14.05|"]],
    ["14|", [{ paste: ".5.1993" }, "14.05.1993|"]],
    ["14.05.1|", [{ key: "." }, "14.05.1|"]],
    ["14[.]05.1993", [{ key: "{Delete}" }, "14.|05.1993"]],
    ["14[.]05.1993", [{ key: "{Backspace}" }, "14|.05.1993"]],
    ["14[.]01.993", [{ key: "6" }, "14.6|0.1993"]],
    // The same rules where equal digits stand next to each other, and for a cut or typed-over selection.
    ["1|1.11.1991", [{ key: "1" }, "1|1.11.1991"], [{ key: "{Backspace}" }, "|11.11.991"]],
    ["14.[05].1993", [{ key: "{Backspace}" }, "14|.19.93"], [{ paste: "6." }, "14.6|1.993"]],
    ["14.05.1993|", [{ paste: "7" }, "14.05.1993|"]],
  ];
  const shownIn = (input: HTMLInputElement) =>
    `${input.value.slice(0, input.selectionStart!)}|${input.value.slice(input.selectionEnd!)}`;

  for (const [from, ...changes] of rows) {
    const name = changes.map(([d, to]) => `${"key" in d ? d.key : `pasting ${d.paste}`} gives ${to}`).join(", ");
    it(`AC-02-33: ${from}: ${name}`, async () => {
      const t = show();
      const input = field(t.birthDate);
      await user.type(input, from.replace(/[^0-9]/g, ""));
      const plain = from.replace(/[[\]|]/g, "");
      if (input.value !== plain) throw new Error(`cannot start with ${from}`);
      const start = from.search(/[[|]/);
      input.setSelectionRange(start, from.includes("[") ? from.indexOf("]") - 1 : start);
      for (const [action, to] of changes) {
        if ("key" in action) await user.keyboard(action.key);
        else await user.paste(action.paste);
        expect(shownIn(input)).toBe(to);
      }
    });
  }

  /** What a phone keyboard sends: only `input`, with the new text and the cursor already in place. */
  const phone: [string, string, string, string][] = [
    // [before, inputType, what the browser made of it, what the app shows]
    ["14.05.1993", "deleteContentBackward", "14.0|.1993", "14.0|1.993"],
    ["14.05.1993", "deleteContentForward", "14|05.1993", "14.|05.1993"],
    ["14.01.993", "insertText", "14.06|1.993", "14.06|.1993"],
    ["14.05.1993", "deleteByCut", "14.|.1993", "14|.19.93"],
    ["10.51.993", "insertFromPaste", "15|0.51.993", "15|.05.1993"],
    ["14.05.1993", "deleteWordBackward", "14.|.1993", "14|.19.93"],
  ];
  for (const [before, inputType, browser, shown] of phone) {
    it(`AC-02-33: ${inputType} without key events turns ${browser} into ${shown}`, () => {
      const t = show();
      const input = field(t.birthDate);
      fireEvent.input(input, { target: { value: before } });
      expect(input.value).toBe(before);
      const cursor = browser.indexOf("|");
      fireEvent.input(input, {
        target: { value: browser.replace("|", ""), selectionStart: cursor, selectionEnd: cursor },
        inputType,
      });
      expect(shownIn(input)).toBe(shown);
    });
  }

  it("AC-02-33: an arrow key can put the cursor on either side of a dot", async () => {
    const t = show();
    const input = field(t.birthDate);
    await user.type(input, "14051993");
    input.setSelectionRange(1, 1);
    for (const place of ["14|.05.1993", "14.|05.1993"]) {
      await user.keyboard("{ArrowRight}");
      expect(shownIn(input)).toBe(place);
    }
  });

  it("AC-02-33: a date filled in by the browser counts as a paste over the whole text", () => {
    const t = show();
    fireEvent.input(field(t.birthDate), { target: { value: "14.5.1993" } });
    expect(field(t.birthDate).value).toBe("14.05.1993");
    fireEvent.input(field(t.birthDate), { target: { value: "1.2.1990" } });
    expect(field(t.birthDate).value).toBe("01.02.1990");
  });

  it("AC-02-33: with 14.01.993 Continue shows the error and sends nothing", async () => {
    const calls = fakeApi({ status: 200 });
    const t = show();
    await fill(t);
    field(t.birthDate).focus();
    field(t.birthDate).setSelectionRange(5, 5);
    await user.keyboard("{Backspace}");
    expect(field(t.birthDate).value).toBe("14.01.993");
    await user.click(button(t.continue));
    expect(errorOf(field(t.birthDate))).toBe(text("en").fieldErrors.birthDate);
    expect(calls).toHaveLength(0);
  });
});

describe("AC-02-34: checking in the browser", () => {
  it("AC-02-34: an empty form shows all errors, sends nothing and moves the focus to the first one", async () => {
    const calls = fakeApi({ status: 200 });
    show(EMPTY);
    await user.click(button(text("en").profile.continue));
    expect(alerts()).toEqual([
      text("en").profile.photoMissing,
      text("en").fieldErrors.firstName,
      text("en").fieldErrors.birthDate,
      text("en").fieldErrors.gender,
      text("en").errors.INVALID_EMAIL,
    ]);
    expect(document.activeElement).toBe(photoInput());
    cleanup();

    const t = show();
    await user.click(button(t.continue));
    const f = text("en").fieldErrors;
    expect(alerts()).toEqual([f.firstName, f.birthDate, f.gender, text("en").errors.INVALID_EMAIL]);
    expect(document.activeElement).toBe(field(t.firstName));
    expect(calls).toHaveLength(0);
    await user.type(field(t.firstName), "O");
    expect(alerts()).toEqual([f.birthDate, f.gender, text("en").errors.INVALID_EMAIL]);
    await user.click(button(t.continue));
    expect(document.activeElement).toBe(field(t.birthDate));
    await user.click(button(t.male));
    expect(alerts()).toEqual([f.birthDate, text("en").errors.INVALID_EMAIL]);
  });

  const dates = [
    ["31.02.1993", "birthDate"],
    ["14.05", "birthDate"],
    ["28.12.2006", "age"],
    ["27.12.1980", "age"],
    ["27.12.2006", null],
    ["28.12.1980", null],
  ] as const;
  for (const [date, error] of dates) {
    it(`AC-02-34: ${date} ${error ? `shows fieldErrors.${error}` : "opens the panel"}`, async () => {
      const calls = fakeApi({ status: 200 });
      const t = show();
      await fill(t, { date });
      await user.click(button(t.continue));
      expect(errorOf(field(t.birthDate))).toBe(error ? text("en").fieldErrors[error] : undefined);
      expect(dialog() === null).toBe(error !== null);
      expect(calls).toHaveLength(0);
    });
  }

  it("AC-02-34: today is the date in Kyiv, also when it is still yesterday in UTC", async () => {
    vi.setSystemTime(Date.UTC(2026, 11, 26, 22, 30));
    const t = show();
    await fill(t, { date: "27.12.2006" });
    await user.click(button(t.continue));
    expect(dialog()).not.toBeNull();
  });
});

describe("AC-02-35: the birth date check", () => {
  for (const [lang, words, age] of [["uk", "14 травня 1993", "Вам 33 роки"], ["en", "14 May 1993", "You're 33"]] as const) {
    it(`AC-02-35: the panel shows the date in words and the age, and sends nothing (${lang})`, async () => {
      const calls = fakeApi({ status: 200 });
      const t = show(NEW, lang);
      await fill(t);
      await user.click(button(t.continue));
      const panel = within(dialog()!);
      expect(panel.getByText(words)).toBeTruthy();
      expect(panel.getByText(age)).toBeTruthy();
      expect(panel.getByText(t.checkText)).toBeTruthy();
      expect(calls).toHaveLength(0);
    });
  }

  it("AC-02-35: checkYes, pressed twice, sends one PATCH with all fields and opens step 2", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    const t = show();
    await fill(t);
    await user.click(button(t.continue));
    await user.dblClick(button(t.checkYes));
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PATCH", url: "/api/v1/me" });
    expect(calls[0].body).toEqual({ firstName: "Olena", birthDate: "1993-05-14", gender: "female", email: "olena@example.com" });
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/profile/interests");
  });

  it("AC-02-35: an email account sends no email", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    const t = show(EMAIL_ACCOUNT);
    await fill(t, { email: null });
    await user.click(button(t.continue));
    await user.click(button(t.checkYes));
    await flush();
    expect(calls[0].body).toEqual({ firstName: "Olena", birthDate: "1993-05-14", gender: "female" });
  });

  const closing: [string, (t: ReturnType<typeof show>) => Promise<void>][] = [
    ["checkNo", (t) => user.click(button(t.checkNo))],
    ["Escape", () => user.keyboard("{Escape}")],
    ["a tap outside", () => user.click(dialog()!.parentElement!)],
  ];
  for (const [name, close] of closing) {
    it(`AC-02-35: ${name} closes the panel, sends nothing and puts the focus in the birth date field`, async () => {
      const calls = fakeApi({ status: 200 });
      const t = show();
      await fill(t);
      await user.click(button(t.continue));
      await close(t);
      expect(dialog()).toBeNull();
      expect(document.activeElement).toBe(field(t.birthDate));
      expect(calls).toHaveLength(0);
    });
  }

  it("AC-02-35: while saving, checkNo, Escape and a tap outside do nothing", async () => {
    const calls = fakeApi("hang");
    const t = show();
    await fill(t);
    await user.click(button(t.continue));
    await user.click(button(t.checkYes));
    const panel = within(dialog()!);
    expect((panel.getByRole("button", { name: t.saving }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(button(t.checkNo));
    await user.keyboard("{Escape}");
    await user.click(dialog()!.parentElement!);
    await user.tab();
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("AC-02-35: Tab stays inside the panel", async () => {
    const t = show();
    await fill(t);
    await user.click(button(t.continue));
    expect(document.activeElement).toBe(dialog());
    await user.tab();
    expect(document.activeElement).toBe(button(t.checkYes));
    await user.tab();
    expect(document.activeElement).toBe(button(t.checkNo));
    await user.tab();
    expect(document.activeElement).toBe(button(t.checkYes));
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(button(t.checkNo));
  });

  it("AC-02-35: after a 500 the panel is closed and the error is on the page", async () => {
    fakeApi({ status: 500 });
    const t = show();
    await fill(t);
    await user.click(button(t.continue));
    await user.click(button(t.checkYes));
    await flush();
    expect(dialog()).toBeNull();
    expect(alerts()).toEqual([text("en").errors.SERVICE_UNAVAILABLE]);
    expect(button(t.continue).disabled).toBe(false);
  });

  for (const [date, words] of [["14.05.2005", "Вам 21 рік"], ["14.05.1993", "Вам 33 роки"], ["14.05.2001", "Вам 25 років"]]) {
    it(`AC-02-35: the age is written as "${words}"`, async () => {
      const t = show(NEW, "uk");
      await fill(t, { date });
      await user.click(button(t.continue));
      expect(within(dialog()!).getByText(words)).toBeTruthy();
    });
  }

  it("AC-02-36: with a saved birth date there is no panel, also at 46", async () => {
    const calls = fakeApi({ status: 200, body: {} });
    const t = show({ ...SAVED, birthDate: "1980-01-01" });
    await user.click(button(t.continue));
    await flush();
    expect(dialog()).toBeNull();
    expect(calls).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith("/en/profile/interests");
  });
});

describe("the photo", () => {
  it("AC-02-59: a photo saved earlier is shown with photoDone and photoChange", () => {
    const t = show(SAVED);
    expect(screen.getByAltText(t.photoAlt).getAttribute("src")).toBe("/api/v1/photos/p1");
    expect(screen.getByText(t.photoDone)).toBeTruthy();
    expect(screen.getByText(t.photoChange)).toBeTruthy();
    expect(screen.queryByText(t.photoAdd)).toBeNull();
  });

  it("AC-02-39: one JPEG is sent in `photo`; the text is shown and Continue waits; then the new photo is shown", async () => {
    let answer!: (r: Response) => void;
    const sent = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    vi.stubGlobal("fetch", sent);
    const t = show(EMPTY);
    expect(screen.getByText(t.photoAdd)).toBeTruthy();
    const original = picture();
    await user.upload(photoInput(), original);
    await flush();
    expect(preparePhoto).toHaveBeenCalledExactlyOnceWith(original);
    expect(sent).toHaveBeenCalledTimes(1);
    const [url, init] = sent.mock.calls[0] as unknown as [string, RequestInit];
    expect([init.method, url]).toEqual(["PUT", "/api/v1/me/photo"]);
    expect((init.headers as Record<string, string>)["Accept-Language"]).toBe("en");
    const files = (init.body as FormData).getAll("photo") as File[];
    expect(files.map((f) => f.type)).toEqual(["image/jpeg"]);
    expect(files[0].size).toBe(4); // the prepared picture, not the original
    expect(screen.getByText(t.photoSending)).toBeTruthy();
    expect(button(t.continue).disabled).toBe(true);
    expect(photoInput().disabled).toBe(true);
    answer(Response.json({ photoUrl: "/api/v1/photos/new" }));
    await flush();
    expect(screen.getByAltText(t.photoAlt).getAttribute("src")).toBe("/api/v1/photos/new");
    expect(screen.getByText(t.photoDone)).toBeTruthy();
    expect(screen.getByText(t.photoChange)).toBeTruthy();
    expect(screen.queryByText(t.photoSending)).toBeNull();
    expect(button(t.continue).disabled).toBe(false);
  });

  const e = text("en").errors;
  const cases: [string, Reply | "cannot open", string, number][] = [
    ["the browser cannot open the file", "cannot open", e.UNSUPPORTED_FORMAT, 0],
    ["400 IMAGE_TOO_SMALL", failure(400, "IMAGE_TOO_SMALL"), e.IMAGE_TOO_SMALL, 0],
    ["415 UNSUPPORTED_FORMAT", failure(415, "UNSUPPORTED_FORMAT"), e.UNSUPPORTED_FORMAT, 0],
    ["413 FILE_TOO_LARGE", failure(413, "FILE_TOO_LARGE"), e.FILE_TOO_LARGE, 0],
    ["413 with another body", { status: 413, body: "Request Entity Too Large" }, e.FILE_TOO_LARGE, 0],
    ["503", failure(503, "SERVICE_UNAVAILABLE"), e.SERVICE_UNAVAILABLE, 0],
    ["no connection", "fail", e.SERVICE_UNAVAILABLE, 0],
    ["no answer in 60 seconds", "hang", e.SERVICE_UNAVAILABLE, 60],
  ];
  for (const [name, reply, shown, wait] of cases) {
    it(`AC-02-40: ${name} shows its text, the old photo stays, and the same file can be chosen again`, async () => {
      const calls = fakeApi(reply === "cannot open" ? { status: 200 } : reply);
      if (reply === "cannot open") vi.mocked(preparePhoto).mockRejectedValue(new Error("no"));
      const t = show(SAVED);
      const file = picture();
      await user.upload(photoInput(), file);
      await flush();
      if (wait) {
        await advance(wait - 1);
        expect(alerts()).toEqual([]);
        await advance(1);
      }
      expect(alerts()).toEqual([shown]);
      expect(errorOf(photoInput())).toBe(shown);
      expect(screen.getByAltText(t.photoAlt).getAttribute("src")).toBe("/api/v1/photos/p1");
      expect(calls).toHaveLength(reply === "cannot open" ? 0 : 1);
      expect(photoInput().value).toBe("");
      await user.upload(photoInput(), file);
      await flush();
      expect(preparePhoto).toHaveBeenCalledTimes(2);
    });
  }
  for (const [status, code] of [[401, "UNAUTHORIZED"], [403, "ACCOUNT_REMOVED"]] as const) {
    it(`AC-02-40: ${status} opens /en/sign-up`, async () => {
      fakeApi(failure(status, code));
      show(SAVED);
      await user.upload(photoInput(), picture());
      await flush();
      expect(navigate).toHaveBeenCalledWith("/en/sign-up");
    });
  }
});

describe("coming back to the page", () => {
  const values = (t: ReturnType<typeof show>) => [
    field(t.firstName).value,
    field(t.birthDate).value,
    button(t.female).getAttribute("aria-pressed"),
    field(t.email).value,
  ];
  const again = (profile: AboutProfile = NEW) => {
    cleanup();
    return show(profile);
  };

  it("AC-02-41: after a reload the typed values are there again, but not for another account", async () => {
    await fill(show());
    expect(values(again())).toEqual(["Olena", "14.05.1993", "true", "olena@example.com"]);
    expect(values(again({ ...NEW, id: "account-9" }))).toEqual(["", "", "false", ""]);
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
  });

  it("AC-02-41: the typed values are deleted after saving", async () => {
    fakeApi({ status: 200, body: {} });
    const t = show();
    await fill(t);
    expect(window.sessionStorage.getItem(KEPT)).not.toBeNull();
    await user.click(button(t.continue));
    await user.click(button(t.checkYes));
    await flush();
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
  });

  it("AC-02-41: they are deleted after a 401 and a 403", async () => {
    for (const status of [401, 403]) {
      cleanup();
      fakeApi({ status });
      const t = show(SAVED);
      await user.type(field(t.firstName), "x");
      expect(window.sessionStorage.getItem(KEPT)).not.toBeNull();
      await user.click(button(t.continue));
      await flush();
      expect(window.sessionStorage.getItem(KEPT)).toBeNull();
    }
  });

  it("AC-02-41: they are deleted after signing out, and stay if signing out fails", async () => {
    await fill(show());
    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    render(<SignOutButton lang="en" />);
    await user.click(button(text("en").account.signOut));
    await flush();
    expect(window.sessionStorage.getItem(KEPT)).not.toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await user.click(button(text("en").account.signOut));
    await flush();
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
  });

  it("AC-02-41: they stay after a 500, so nothing typed is lost", async () => {
    fakeApi({ status: 500 });
    const t = show(SAVED);
    await user.type(field(t.firstName), "x");
    await user.click(button(t.continue));
    await flush();
    expect(field(again(SAVED).firstName).value).toBe("Olenax");
  });

  it("AC-02-41: with sessionStorage throwing on every use, step 1 still works", async () => {
    vi.stubGlobal("sessionStorage", undefined);
    const boom = () => {
      throw new Error("blocked");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(boom);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(boom);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(boom);
    const calls = fakeApi({ status: 200, body: {} });
    const t = show();
    await fill(t);
    await user.click(button(t.continue));
    await user.click(button(t.checkYes));
    await flush();
    expect(calls).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith("/en/profile/interests");
  });

  it("AC-02-49: with an unfinished profile back opens the start page without a request", async () => {
    const calls = fakeApi({ status: 200 });
    const t = show();
    await user.click(button(t.back));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en");
    expect(calls).toHaveLength(0);
  });

  it("AC-02-49: with a finished profile back opens /account without a request, and the typed values win over the saved ones", async () => {
    const calls = fakeApi({ status: 200 });
    const t = show(SAVED);
    await user.clear(field(t.firstName));
    await user.type(field(t.firstName), "Zorianna");
    await user.clear(field(t.email));
    await user.click(button(t.back));
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/account");
    expect(calls).toHaveLength(0);
    expect(values(again(SAVED))).toEqual(["Zorianna", "14.05.1993", "true", ""]);
  });

  it("AC-02-55: after saving the saved values are shown; values typed later win, except the birth date and the gender", async () => {
    fakeApi({ status: 200, body: {} });
    let t = show();
    await fill(t);
    await user.click(button(t.continue));
    await user.click(button(t.checkYes));
    await flush();
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
    t = again(SAVED);
    expect(values(t)).toEqual(["Olena", "14.05.1993", "true", "olena@example.com"]);
    expect(field(t.birthDate).readOnly).toBe(true);
    expect(dialog()).toBeNull();
    fireEvent.change(field(t.firstName), { target: { value: "Zorianna" } });
    expect(button(t.male).disabled).toBe(true);
    fireEvent.change(field(t.email), { target: { value: "z@example.com" } });
    t = again(SAVED);
    expect(values(t)).toEqual(["Zorianna", "14.05.1993", "true", "z@example.com"]);
    expect(button(t.female).getAttribute("aria-pressed")).toBe("true");
    expect(field(t.birthDate).readOnly).toBe(true);
  });

  it("AC-02-55: an older kept gender never replaces the saved one (EC-02-13)", async () => {
    const first = render(<AboutStep lang="en" profile={{ ...SAVED, gender: null }} />);
    const t = text("en").profile;
    await user.click(button(t.male));
    first.unmount();
    show(SAVED);
    expect(button(t.female).getAttribute("aria-pressed")).toBe("true");
    expect(button(t.male).getAttribute("aria-pressed")).toBe("false");
  });

  it("AC-02-55: an older kept birth date never replaces the saved one (EC-02-13)", async () => {
    await fill(show(), { date: "01.01.1990" });
    expect(field(again(SAVED).birthDate).value).toBe("14.05.1993");
  });
});

describe("AC-02-61: the photo is required", () => {
  for (const lang of langs) {
    it(`AC-02-61: without a photo Continue shows the error under it and sends nothing (${lang})`, async () => {
      const calls = fakeApi({ status: 200, body: { photoUrl: "/api/v1/photos/new" } }, { status: 200, body: {} });
      const t = show(EMPTY, lang);
      await fill(t);
      await user.click(button(t.continue));
      expect(alerts()).toEqual([t.photoMissing]);
      expect(errorOf(photoInput())).toBe(t.photoMissing);
      expect(document.activeElement).toBe(photoInput());
      expect(dialog()).toBeNull();
      expect(calls).toHaveLength(0);

      await user.upload(photoInput(), picture());
      await flush();
      expect(alerts()).toEqual([]);
      await user.click(button(t.continue));
      await user.click(button(t.checkYes));
      await flush();
      expect(calls.map((c) => c.method)).toEqual(["PUT", "PATCH"]);
      expect(navigate).toHaveBeenCalledExactlyOnceWith(`/${lang}/profile/interests`);
    });
  }

  it("AC-02-61: after an upload that failed Continue still asks for a photo", async () => {
    const calls = fakeApi(failure(400, "IMAGE_TOO_SMALL"));
    const t = show(EMPTY);
    await fill(t);
    await user.upload(photoInput(), picture());
    await flush();
    expect(alerts()).toEqual([text("en").errors.IMAGE_TOO_SMALL]);
    await user.click(button(t.continue));
    expect(alerts()).toEqual([t.photoMissing]);
    expect(calls).toHaveLength(1);
  });
});

describe("AC-02-62: signing out on step 1", () => {
  for (const lang of langs) {
    it(`AC-02-62: the link is there only while the profile is not finished (${lang})`, () => {
      const name = text(lang).account.signOut;
      show(NEW, lang);
      expect(button(name)).toBeTruthy();
      cleanup();
      show(SAVED, lang);
      expect(screen.queryByRole("button", { name })).toBeNull();
    });
  }

  it("AC-02-62: it signs out, deletes the typed values and opens the start page", async () => {
    const t = show();
    await fill(t);
    expect(window.sessionStorage.getItem(KEPT)).not.toBeNull();
    const sent = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", sent);
    await user.click(button(text("en").account.signOut));
    await flush();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem(KEPT)).toBeNull();
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en");
  });

  it("AC-02-62: it cannot be used while the step is saved", async () => {
    fakeApi("hang");
    const t = show({ ...SAVED, finished: false });
    await user.click(button(t.continue));
    expect(button(text("en").account.signOut).disabled).toBe(true);
  });
});

describe("AC-02-50: screen readers", () => {
  for (const lang of langs) {
    it(`AC-02-50: labels, linked errors and the named panel on step 1 (${lang})`, async () => {
      const t = show(NEW, lang);
      const f = text(lang).fieldErrors;
      await user.click(button(t.continue));
      expect(errorOf(field(t.firstName))).toBe(f.firstName);
      expect(errorOf(field(t.birthDate))).toBe(f.birthDate);
      expect(errorOf(screen.getByRole("group", { name: t.gender }))).toBe(f.gender);
      expect(errorOf(field(t.email))).toBe(text(lang).errors.INVALID_EMAIL);
      await fill(t);
      await user.click(button(t.continue));
      expect(screen.getByRole("dialog", { name: t.checkTitle })).toBeTruthy();
      expect(photoInput().labels).toHaveLength(1);
      expect(field(t.firstName).autocomplete).toBe("given-name");
      expect([field(t.email).autocomplete, field(t.email).inputMode || field(t.email).getAttribute("inputmode")]).toEqual(["email", "email"]);
      expect(field(t.birthDate).getAttribute("inputmode")).toBe("numeric");
    });
  }
});

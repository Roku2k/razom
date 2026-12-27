// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

vi.mock("next/navigation", () => ({
  usePathname: () => "/uk/sign-up",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/navigate", () => ({ navigate: vi.fn() }));

import { navigate } from "@/lib/navigate";
import { advance, fakeFetch, failure, flush, SENT, START, type Reply } from "./harness";
import { SignInFlow } from "./sign-in-flow";
import { SignOutButton } from "./sign-out-button";

type Lang = "uk" | "en";
const STORAGE_KEY = "razom.signIn";
const PHONE = "+380501234567";
const TOKEN = "T".repeat(43);

let fetchMock: ReturnType<typeof fakeFetch>;
let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.setSystemTime(START);
  // Testing Library only knows Jest's fake timers: this lets it move Vitest's clock too.
  vi.stubGlobal("jest", { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  window.sessionStorage.clear();
  vi.mocked(navigate).mockClear();
  user = userEvent.setup({ delay: null });
  setRoutes({});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setRoutes(routes: Record<string, Reply[]>) {
  fetchMock = fakeFetch(routes);
  vi.stubGlobal("fetch", fetchMock.fn);
}

const text = (lang: Lang) => messages[lang];
const wrongCode = (left: number) => failure(400, "INVALID_CODE", { attemptsLeft: left });

function show(lang: Lang = "en") {
  const view = render(<SignInFlow lang={lang} />);
  return { ...view, m: text(lang), t: text(lang).signIn, e: text(lang).errors };
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const alertText = () => screen.getByRole("alert").textContent;

async function setText(el: HTMLInputElement, value: string) {
  await user.clear(el);
  if (value) await user.type(el, value);
}

/** Types the phone and presses Send code. */
async function sendPhone(lang: Lang, value = PHONE) {
  const t = text(lang).signIn;
  await setText(field(t.phoneLabel), value);
  await user.click(button(t.send));
  await flush();
}

async function toCodeStep(lang: Lang = "en", value = PHONE) {
  setRoutes({ code: [SENT], verify: [{ status: 503 }] });
  const view = show(lang);
  await sendPhone(lang, value);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(text(lang).signIn.codeTitle);
  return view;
}

describe("AC-01-33: the first step", () => {
  it("AC-01-33: the page opens on the phone step with +380 in the field", () => {
    const { t } = show();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.phoneTitle);
    expect(field(t.phoneLabel).value).toBe("+380 ");
  });

  it("AC-01-33: switching to email and back keeps both typed values", async () => {
    const { t } = show();
    await setText(field(t.phoneLabel), "+380 50 123");
    await user.click(button(t.toEmail));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.emailTitle);
    await user.type(field(t.emailLabel), "anna@example.com");
    await user.click(button(t.toPhone));
    expect(field(t.phoneLabel).value).toBe("+380 50 123");
    await user.click(button(t.toEmail));
    expect(field(t.emailLabel).value).toBe("anna@example.com");
  });

  it("AC-01-33: an emptied phone field stays empty, and email has the placeholder", async () => {
    const { t } = show();
    await setText(field(t.phoneLabel), "");
    expect(field(t.phoneLabel).value).toBe("");
    expect(field(t.phoneLabel).getAttribute("placeholder")).toBeNull();
    await user.click(button(t.toEmail));
    expect(field(t.emailLabel).getAttribute("placeholder")).toBe(t.emailPlaceholder);
  });

  it("AC-01-33: the back button is a link to the home page", () => {
    const { t } = show("uk");
    expect(screen.getByRole("link", { name: text("uk").signIn.back }).getAttribute("href")).toBe("/uk");
    expect(t.back).toBe("Назад");
  });
});

describe("AC-01-34: cleaning and checking the value", () => {
  const good: [string, string][] = [
    ["+380+380501234567", "+380501234567"],
    ["+380380501234567", "+380501234567"],
    ["+3800501234567", "+380501234567"],
    ["0501234567", "+380501234567"],
    ["380501234567", "+380501234567"],
    ["00447700900123", "+447700900123"],
    [" 050 123-45-67", "+380501234567"],
    ["+380 (50) 123 45 67", "+380501234567"],
  ];
  for (const [typed, sent] of good) {
    it(`AC-01-34: "${typed}" requests a code for ${sent}`, async () => {
      setRoutes({ code: [SENT] });
      show();
      await sendPhone("en", typed);
      expect(fetchMock.calls).toHaveLength(1);
      expect(fetchMock.calls[0].body).toEqual({ phone: sent });
    });
  }

  const bad = ["+380 ", "+38050123456", "+3805012345678", "", "+0044770090012", "abc"];
  for (const typed of bad) {
    it(`AC-01-34: "${typed}" shows INVALID_PHONE and requests nothing`, async () => {
      setRoutes({ code: [SENT] });
      const { e } = show();
      await sendPhone("en", typed);
      expect(alertText()).toBe(e.INVALID_PHONE);
      expect(fetchMock.calls).toHaveLength(0);
    });
  }

  it("AC-01-34: an empty or wrong email shows INVALID_EMAIL and requests nothing", async () => {
    setRoutes({ code: [SENT] });
    const { t, e } = show();
    await user.click(button(t.toEmail));
    await user.click(button(t.send));
    expect(alertText()).toBe(e.INVALID_EMAIL);
    await setText(field(t.emailLabel), "anna@@example");
    await user.click(button(t.send));
    expect(alertText()).toBe(e.INVALID_EMAIL);
    expect(fetchMock.calls).toHaveLength(0);
  });

  it("AC-01-34: ' Anna-K@Example.com ' requests a code for anna-k@example.com", async () => {
    setRoutes({ code: [SENT] });
    const { t } = show();
    await user.click(button(t.toEmail));
    await setText(field(t.emailLabel), " Anna-K@Example.com ");
    await user.click(button(t.send));
    await flush();
    expect(fetchMock.calls[0].body).toEqual({ email: "anna-k@example.com" });
  });

  it("AC-01-34: the Enter key sends like the button", async () => {
    setRoutes({ code: [SENT] });
    const { t } = show();
    await setText(field(t.phoneLabel), "0501234567");
    await user.keyboard("{Enter}");
    await flush();
    expect(fetchMock.calls[0].body).toEqual({ phone: PHONE });
  });
});

describe("AC-01-35: the request", () => {
  for (const lang of ["uk", "en"] as const) {
    it(`AC-01-35: sends only phone, with Accept-Language ${lang}`, async () => {
      setRoutes({ code: [SENT] });
      show(lang);
      await sendPhone(lang);
      expect(Object.keys(fetchMock.calls[0].body ?? {})).toEqual(["phone"]);
      expect(fetchMock.calls[0].headers["Accept-Language"]).toBe(lang);
    });
  }

  it("AC-01-35: sends only email", async () => {
    setRoutes({ code: [SENT] });
    const { t } = show();
    await user.click(button(t.toEmail));
    await user.type(field(t.emailLabel), "a@b.co");
    await user.click(button(t.send));
    await flush();
    expect(Object.keys(fetchMock.calls[0].body ?? {})).toEqual(["email"]);
  });

  it("AC-01-35: while it runs the button shows Sending… and a second press sends nothing", async () => {
    setRoutes({ code: ["hang"] });
    const { t } = show();
    await sendPhone("en");
    const sending = button(t.sending);
    expect(sending.disabled).toBe(true);
    await user.click(sending);
    await user.keyboard("{Enter}");
    expect(fetchMock.count("code")).toBe(1);
  });
});

describe("AC-01-36: the answers of /code", () => {
  it("AC-01-36: 200 opens the code step", async () => {
    show();
    setRoutes({ code: [SENT] });
    await sendPhone("en");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(text("en").signIn.codeTitle);
  });

  const fieldErrors: [string, string, boolean][] = [
    ["INVALID_PHONE", "phone", true],
    ["INVALID_EMAIL", "email", false],
    ["VALIDATION_ERROR", "phone", true],
  ];
  for (const [code, , phoneFlow] of fieldErrors) {
    it(`AC-01-36: 400 ${code} shows its text under the field`, async () => {
      setRoutes({ code: [failure(400, code)] });
      const { t, e } = show();
      if (phoneFlow) {
        await sendPhone("en");
      } else {
        await user.click(button(t.toEmail));
        await user.type(field(t.emailLabel), "a@b.co");
        await user.click(button(t.send));
        await flush();
      }
      expect(alertText()).toBe(e[code as "INVALID_PHONE"]);
    });
  }

  it("AC-01-36: 422 NO_TELEGRAM shows the yellow card, and its button opens the email step", async () => {
    setRoutes({ code: [failure(422, "NO_TELEGRAM")] });
    const { t } = show();
    await sendPhone("en");
    expect(screen.getByText(t.noTelegramTitle)).toBeTruthy();
    expect(screen.getByText(t.noTelegramText)).toBeTruthy();
    await user.click(button(t.toEmailShort));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.emailTitle);
    expect(screen.queryByText(t.noTelegramTitle)).toBeNull();
  });

  it("AC-01-36: 429 shows a countdown and blocks the button; at its end the button works again", async () => {
    setRoutes({ code: [failure(429, "TOO_MANY_REQUESTS", { retryAfter: 45 })] });
    const { t } = show();
    await sendPhone("en");
    expect(screen.getByText(t.wait.replace("{time}", "0:45"))).toBeTruthy();
    expect(button(t.send).disabled).toBe(true);
    await advance(30);
    expect(screen.getByText(t.wait.replace("{time}", "0:15"))).toBeTruthy();
    await advance(15);
    expect(screen.queryByText(/You can request/)).toBeNull();
    expect(button(t.send).disabled).toBe(false);
  });

  const others: [string, Reply, number][] = [
    ["500", { status: 500 }, 0],
    ["503", failure(503, "SERVICE_UNAVAILABLE"), 0],
    ["no connection", "fail", 0],
    ["no answer in 20 seconds", "hang", 20],
  ];
  for (const [name, reply, wait] of others) {
    it(`AC-01-36: ${name} shows SERVICE_UNAVAILABLE under the field`, async () => {
      setRoutes({ code: [reply] });
      const { e } = show();
      await sendPhone("en");
      if (wait) await advance(wait);
      expect(alertText()).toBe(e.SERVICE_UNAVAILABLE);
    });
  }

  it("AC-01-36: editing removes the error, the card and the countdown", async () => {
    const { t } = show();
    setRoutes({ code: [failure(429, "TOO_MANY_REQUESTS", { retryAfter: 45 })] });
    await sendPhone("en");
    expect(screen.getByText(/You can request/)).toBeTruthy();
    await setText(field(t.phoneLabel), "+380509999991");
    expect(screen.queryByText(/You can request/)).toBeNull();
    expect(button(t.send).disabled).toBe(false);

    setRoutes({ code: [failure(422, "NO_TELEGRAM")] });
    await user.click(button(t.send));
    await flush();
    expect(screen.getByText(t.noTelegramTitle)).toBeTruthy();
    await setText(field(t.phoneLabel), "+380509999992");
    expect(screen.queryByText(t.noTelegramTitle)).toBeNull();

    setRoutes({ code: [{ status: 500 }] });
    await user.click(button(t.send));
    await flush();
    expect(screen.getByRole("alert")).toBeTruthy();
    await setText(field(t.phoneLabel), "+380509999993");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC-01-36: switching the flow removes the error", async () => {
    setRoutes({ code: [{ status: 500 }] });
    const { t } = show();
    await sendPhone("en");
    await user.click(button(t.toEmail));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("AC-01-37: the same code is still waiting", () => {
  it("AC-01-37: the same number with other spaces opens the code step without a request", async () => {
    const { t } = await toCodeStep();
    await advance(30);
    await user.click(button(t.back));
    expect(field(t.phoneLabel).value).toBe(PHONE);
    await setText(field(t.phoneLabel), "+380 50 123 45 67");
    await user.click(button(t.send));
    await flush();
    expect(fetchMock.count("code")).toBe(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.codeTitle);
    expect(screen.getByText(t.wait.replace("{time}", "0:30"))).toBeTruthy();
  });

  it("AC-01-37: another number sends a request", async () => {
    const { t } = await toCodeStep();
    await advance(30);
    await user.click(button(t.changePhone));
    await setText(field(t.phoneLabel), "+380509999999");
    await user.click(button(t.send));
    await flush();
    expect(fetchMock.count("code")).toBe(2);
    expect(fetchMock.calls[1].body).toEqual({ phone: "+380509999999" });
  });
});

describe("AC-01-38: the code field", () => {
  it("AC-01-38: keeps only digits, at most 4, also when pasting", async () => {
    const { t } = await toCodeStep();
    const code = field(t.codeLabel);
    await user.type(code, "1a2b3c4d5");
    expect(code.value).toBe("1234");
    await user.clear(code);
    await user.click(code);
    await user.paste("48 17 5");
    expect(code.value).toBe("4817");
  });

  it("AC-01-38: Continue works only with 4 digits, and the 4th digit sends nothing", async () => {
    const { t } = await toCodeStep();
    const code = field(t.codeLabel);
    await user.type(code, "123");
    expect(button(t.continue).disabled).toBe(true);
    await user.keyboard("{Enter}");
    await user.type(code, "4");
    expect(button(t.continue).disabled).toBe(false);
    expect(fetchMock.count("verify")).toBe(0);
  });
});

describe("AC-01-39: the answers of /verify", () => {
  async function submit(lang: Lang, reply: Reply, digits = "9926") {
    const view = await toCodeStep(lang);
    setRoutes({ code: [SENT], verify: [reply] });
    await user.type(field(view.t.codeLabel), digits);
    await user.click(button(view.t.continue));
    await flush();
    return view;
  }

  it("AC-01-39: 200 opens the account page and ignores accessToken", async () => {
    const { t } = await submit("en", { status: 200, body: { accessToken: TOKEN, isNewUser: false } });
    expect(navigate).toHaveBeenCalledExactlyOnceWith("/en/account");
    expect(fetchMock.calls.at(-1)).toMatchObject({
      path: "verify",
      body: { phone: PHONE, code: "9926" },
    });
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect(t.continue).toBe("Continue");
  });

  it("AC-01-39: 400 INVALID_CODE shows the attempts, red boxes, the digits selected and in focus", async () => {
    const { t } = await submit("en", wrongCode(3));
    expect(alertText()).toBe("The code is incorrect. Attempts left: 3.");
    const code = field(t.codeLabel);
    expect(code.value).toBe("9926");
    expect(code.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(code);
    expect([code.selectionStart, code.selectionEnd]).toEqual([0, 4]);
    expect(document.querySelectorAll(".border-danger")).toHaveLength(4);
  });

  it("AC-01-39: after INVALID_CODE one typed digit leaves only that digit and removes the error", async () => {
    const { t } = await submit("en", wrongCode(3));
    await user.keyboard("5");
    expect(field(t.codeLabel).value).toBe("5");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelectorAll(".border-danger")).toHaveLength(0);
  });

  it("AC-01-39: after INVALID_CODE a click on the field keeps all 4 digits selected, then one digit replaces them", async () => {
    const { t } = await submit("en", wrongCode(3));
    const code = field(t.codeLabel);
    await user.click(code);
    expect([code.selectionStart, code.selectionEnd]).toEqual([0, 4]);
    await user.keyboard("7");
    expect(code.value).toBe("7");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC-01-39: after INVALID_CODE pasting 1234 leaves 1234 and removes the error", async () => {
    const { t } = await submit("en", wrongCode(2));
    await user.paste("1234");
    expect(field(t.codeLabel).value).toBe("1234");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("AC-01-39: after INVALID_CODE Backspace leaves an empty field and removes the error", async () => {
    const { t } = await submit("en", wrongCode(1));
    await user.keyboard("{Backspace}");
    expect(field(t.codeLabel).value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  const locks: [number, string][] = [
    [410, "CODE_EXPIRED"],
    [429, "TOO_MANY_ATTEMPTS"],
    [403, "ACCOUNT_REMOVED"],
  ];
  for (const [status, code] of locks) {
    it(`AC-01-39: ${status} ${code} shows its text, empties and locks the field and Continue`, async () => {
      const { t, e } = await submit("en", failure(status, code));
      expect(alertText()).toBe(e[code as "CODE_EXPIRED"]);
      expect(field(t.codeLabel).value).toBe("");
      expect(field(t.codeLabel).disabled).toBe(true);
      expect(button(t.continue).disabled).toBe(true);
    });
  }

  const others: [string, Reply][] = [
    ["500", { status: 500 }],
    ["no connection", "fail"],
    ["400 VALIDATION_ERROR", failure(400, "VALIDATION_ERROR")],
  ];
  for (const [name, reply] of others) {
    it(`AC-01-39: ${name} shows SERVICE_UNAVAILABLE, keeps the digits, and Continue works again`, async () => {
      const { t, e } = await submit("en", reply);
      expect(alertText()).toBe(e.SERVICE_UNAVAILABLE);
      expect(field(t.codeLabel).value).toBe("9926");
      expect(button(t.continue).disabled).toBe(false);
    });
  }

  it("AC-01-39: no answer in 20 seconds shows SERVICE_UNAVAILABLE", async () => {
    const { t, e } = await submit("en", "hang");
    expect(button(t.checking).disabled).toBe(true);
    await advance(20);
    expect(alertText()).toBe(e.SERVICE_UNAVAILABLE);
    expect(field(t.codeLabel).value).toBe("9926");
  });

  it("AC-01-39: two quick presses on Continue send one request", async () => {
    const view = await toCodeStep("en");
    setRoutes({ verify: ["hang"] });
    await user.type(field(view.t.codeLabel), "9926");
    await user.click(button(view.t.continue));
    await user.click(button(view.t.checking));
    await user.keyboard("{Enter}");
    expect(fetchMock.count("verify")).toBe(1);
    expect(field(view.t.codeLabel).readOnly).toBe(true);
  });
});

describe("AC-01-40: the countdown and a new code", () => {
  it("AC-01-40: shows 0:45 after 15 seconds, and the link after 60 seconds", async () => {
    const { t } = await toCodeStep();
    expect(screen.getByText(t.wait.replace("{time}", "1:00"))).toBeTruthy();
    await advance(15);
    expect(screen.getByText(t.wait.replace("{time}", "0:45"))).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.resend })).toBeNull();
    await advance(45);
    expect(screen.queryByText(/You can request/)).toBeNull();
    expect(button(t.resend)).toBeTruthy();
  });

  it("AC-01-40: a new code empties the field, restarts the countdown and shows Resent", async () => {
    const { t } = await toCodeStep();
    await user.type(field(t.codeLabel), "12");
    await advance(60);
    await user.click(button(t.resend));
    await flush();
    expect(field(t.codeLabel).value).toBe("");
    expect(within(screen.getByRole("status")).getByText(t.resent)).toBeTruthy();
    expect(screen.getByText(t.wait.replace("{time}", "1:00"))).toBeTruthy();
    expect(fetchMock.calls.at(-1)).toMatchObject({ path: "code", body: { phone: PHONE } });
    await user.type(field(t.codeLabel), "1");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("AC-01-40: a 429 of /code with retryAfter 3900 shows 1:05:00", async () => {
    const { t } = await toCodeStep();
    await advance(60);
    setRoutes({ code: [failure(429, "TOO_MANY_REQUESTS", { retryAfter: 3900 })] });
    await user.click(button(t.resend));
    await flush();
    expect(screen.getByText(t.wait.replace("{time}", "1:05:00"))).toBeTruthy();
  });

  it("AC-01-40: another answer shows its text and changes nothing else", async () => {
    const { t, e } = await toCodeStep();
    await user.type(field(t.codeLabel), "12");
    await advance(60);
    setRoutes({ code: [failure(422, "NO_TELEGRAM")] });
    await user.click(button(t.resend));
    await flush();
    expect(alertText()).toBe(e.NO_TELEGRAM);
    expect(field(t.codeLabel).value).toBe("12");
    expect(button(t.resend)).toBeTruthy();
  });

  it("AC-01-40: the link also appears under an error", async () => {
    const view = await toCodeStep();
    setRoutes({ verify: [wrongCode(3)] });
    await advance(60);
    await user.type(field(view.t.codeLabel), "1234");
    await user.click(button(view.t.continue));
    await flush();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(button(view.t.resend)).toBeTruthy();
  });
});

describe("AC-01-41: going back", () => {
  it("AC-01-41: Back and Change number return to the phone step with the number in the field", async () => {
    const { t } = await toCodeStep();
    await user.click(button(t.back));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.phoneTitle);
    expect(field(t.phoneLabel).value).toBe(PHONE);
    await user.click(button(t.send));
    await flush();
    await user.click(button(t.changePhone));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.phoneTitle);
    expect(field(t.phoneLabel).value).toBe(PHONE);
  });

  it("AC-01-41: for an email code, Change email returns to the email step", async () => {
    setRoutes({ code: [SENT] });
    const { t } = show();
    await user.click(button(t.toEmail));
    await user.type(field(t.emailLabel), "a@b.co");
    await user.click(button(t.send));
    await flush();
    await user.click(button(t.changeEmail));
    expect(field(t.emailLabel).value).toBe("a@b.co");
  });
});

describe("AC-01-42: coming back to the page", () => {
  function reload(lang: Lang = "en") {
    cleanup();
    return show(lang);
  }

  it("AC-01-42: a reload at 20 seconds opens the code step with the same number and 0:40", async () => {
    await toCodeStep();
    await advance(20);
    const { t } = reload();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.codeTitle);
    expect(screen.getByTestId("code-address").textContent).toBe("+380 50 123 45 67");
    expect(screen.getByText(t.wait.replace("{time}", "0:40"))).toBeTruthy();
    expect(field(t.codeLabel).value).toBe("");
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("AC-01-42: a reload at exactly 10 minutes opens the code step", async () => {
    await toCodeStep();
    await advance(600);
    const { t } = reload();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.codeTitle);
    expect(button(t.resend)).toBeTruthy();
  });

  it("AC-01-42: a reload at 10 minutes and 1 second opens the phone step with the number filled in", async () => {
    await toCodeStep();
    await advance(601);
    const { t } = reload();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.phoneTitle);
    expect(field(t.phoneLabel).value).toBe(PHONE);
  });

  it("AC-01-42: an email code that is too old opens the email step", async () => {
    setRoutes({ code: [SENT] });
    const first = show();
    await user.click(button(first.t.toEmail));
    await user.type(field(first.t.emailLabel), "a@b.co");
    await user.click(button(first.t.send));
    await flush();
    await advance(601);
    const { t } = reload();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.emailTitle);
    expect(field(t.emailLabel).value).toBe("a@b.co");
  });

  it("AC-01-42: it opens the saved step also when the last code belongs to the other flow", async () => {
    await toCodeStep();
    await user.click(button(text("en").signIn.changePhone));
    await user.click(button(text("en").signIn.toEmail));
    const { t } = reload();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(t.emailTitle);
  });

  const locks: [number, string][] = [
    [410, "CODE_EXPIRED"],
    [429, "TOO_MANY_ATTEMPTS"],
    [403, "ACCOUNT_REMOVED"],
  ];
  for (const [status, code] of locks) {
    it(`AC-01-42: a field locked by ${code} is empty and locked after a reload; a new code unlocks it`, async () => {
      const first = await toCodeStep();
      setRoutes({ code: [SENT], verify: [failure(status, code)] });
      await user.type(field(first.t.codeLabel), "9926");
      await user.click(button(first.t.continue));
      await flush();
      const { t, e } = reload();
      expect(alertText()).toBe(e[code as "CODE_EXPIRED"]);
      expect(field(t.codeLabel).value).toBe("");
      expect(field(t.codeLabel).disabled).toBe(true);
      await advance(60);
      await user.click(button(t.resend));
      await flush();
      expect(field(t.codeLabel).disabled).toBe(false);
      expect(screen.queryByRole("alert")).toBeNull();
    });
  }

  it("AC-01-42: the saved data never has the code digits or the token, and is empty after signing in", async () => {
    const view = await toCodeStep();
    setRoutes({ verify: [wrongCode(3)] });
    await user.type(field(view.t.codeLabel), "9926");
    await user.click(button(view.t.continue));
    await flush();
    const saved = window.sessionStorage.getItem(STORAGE_KEY) ?? "";
    expect(saved).toContain(PHONE);
    expect(saved).not.toContain("9926");

    setRoutes({ verify: [{ status: 200, body: { accessToken: TOKEN } }] });
    await user.click(button(view.t.continue));
    await flush();
    expect(navigate).toHaveBeenCalledWith("/en/account");
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain(TOKEN);
  });
});

describe("AC-01-43: sessionStorage cannot be used", () => {
  it("AC-01-43: a full sign-in still works when sessionStorage throws on every use", async () => {
    const original = window.sessionStorage;
    Object.defineProperty(window, "sessionStorage", {
      configurable: true,
      get() {
        throw new Error("blocked");
      },
    });
    try {
      setRoutes({ code: [SENT], verify: [{ status: 200, body: {} }] });
      const { t } = show();
      await sendPhone("en");
      await user.type(field(t.codeLabel), "9926");
      await user.click(button(t.continue));
      await flush();
      expect(navigate).toHaveBeenCalledWith("/en/account");
    } finally {
      Object.defineProperty(window, "sessionStorage", { configurable: true, value: original });
    }
  });
});

describe("AC-01-44: sign out", () => {
  for (const status of [204, 401]) {
    it(`AC-01-44: ${status} opens the home page`, async () => {
      setRoutes({ logout: [{ status }] });
      render(<SignOutButton lang="uk" />);
      await user.click(button(text("uk").account.signOut));
      await flush();
      expect(navigate).toHaveBeenCalledExactlyOnceWith("/uk");
      expect(fetchMock.calls[0].headers["Accept-Language"]).toBe("uk");
    });
  }

  for (const [name, reply] of [
    ["503", failure(503, "SERVICE_UNAVAILABLE")],
    ["no connection", "fail"],
  ] as [string, Reply][]) {
    it(`AC-01-44: ${name} shows the error above the button`, async () => {
      setRoutes({ logout: [reply] });
      render(<SignOutButton lang="en" />);
      await user.click(button("Sign out"));
      await flush();
      expect(alertText()).toBe(text("en").errors.SERVICE_UNAVAILABLE);
      expect(navigate).not.toHaveBeenCalled();
      expect(button("Sign out").disabled).toBe(false);
    });
  }

  it("AC-01-44: while it runs the button cannot be pressed again", async () => {
    setRoutes({ logout: ["hang"] });
    render(<SignOutButton lang="en" />);
    await user.click(button("Sign out"));
    expect(button("Sign out").disabled).toBe(true);
    await user.click(button("Sign out"));
    expect(fetchMock.count("logout")).toBe(1);
  });
});

describe("AC-01-45: access", () => {
  it("AC-01-45: every field has its label, with the right type, inputmode and autocomplete", async () => {
    const { t } = await toCodeStep();
    const code = field(t.codeLabel);
    expect(code.getAttribute("inputmode")).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    await user.click(button(t.back));
    const phone = field(t.phoneLabel);
    expect([phone.type, phone.getAttribute("inputmode"), phone.getAttribute("autocomplete")]).toEqual([
      "tel",
      "tel",
      "tel",
    ]);
    await user.click(button(t.toEmail));
    const email = field(t.emailLabel);
    expect([email.type, email.getAttribute("inputmode"), email.getAttribute("autocomplete")]).toEqual([
      "email",
      "email",
      "email",
    ]);
  });

  it("AC-01-45: an error has role=alert and its id is in aria-describedby of the field", async () => {
    const { t } = show();
    await sendPhone("en", "");
    const alert = screen.getByRole("alert");
    expect(field(t.phoneLabel).getAttribute("aria-describedby")?.split(" ")).toContain(alert.id);
    expect(alert.id).not.toBe("");
  });

  it("AC-01-45: the code error is linked to the code field, and Resent has role=status", async () => {
    const view = await toCodeStep();
    setRoutes({ verify: [wrongCode(3)] });
    await user.type(field(view.t.codeLabel), "9926");
    await user.click(button(view.t.continue));
    await flush();
    const alert = screen.getByRole("alert");
    expect(field(view.t.codeLabel).getAttribute("aria-describedby")?.split(" ")).toContain(alert.id);
    await advance(60);
    setRoutes({ code: [SENT] });
    await user.click(button(view.t.resend));
    await flush();
    expect(screen.getByRole("status").textContent).toBe(view.t.resent);
  });

  it("AC-01-45: after each change of step the field has the focus", async () => {
    setRoutes({ code: [SENT] });
    const { t } = show();
    expect(document.activeElement).toBe(field(t.phoneLabel));
    await user.click(button(t.toEmail));
    expect(document.activeElement).toBe(field(t.emailLabel));
    await user.click(button(t.toPhone));
    expect(document.activeElement).toBe(field(t.phoneLabel));
    await sendPhone("en");
    expect(document.activeElement).toBe(field(t.codeLabel));
    await user.click(button(t.back));
    expect(document.activeElement).toBe(field(t.phoneLabel));
  });

  it("AC-01-45: the icons are hidden from screen readers", () => {
    show();
    const svgs = document.querySelectorAll("svg");
    expect(svgs.length).toBeGreaterThan(0);
    for (const svg of svgs) expect(svg.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("AC-01-48: the address on the code step", () => {
  it("AC-01-48: +380501234567 is shown as +380 50 123 45 67, in an element that does not wrap", async () => {
    await toCodeStep();
    const el = screen.getByTestId("code-address");
    expect(el.textContent).toBe("+380 50 123 45 67");
    expect(el.style.whiteSpace).toBe("nowrap");
    expect(el.closest("p")?.textContent).toBe(
      text("en").signIn.codeTextTelegram.replace("{address}", "+380 50 123 45 67"),
    );
  });

  it("AC-01-48: +447700900123 is shown unchanged", async () => {
    await toCodeStep("en", "+447700900123");
    expect(screen.getByTestId("code-address").textContent).toBe("+447700900123");
  });

  it("AC-01-48: an email is shown in lower case, with the email text", async () => {
    setRoutes({ code: [SENT] });
    const { t } = show();
    await user.click(button(t.toEmail));
    await user.type(field(t.emailLabel), "Anna@Example.COM");
    await user.click(button(t.send));
    await flush();
    expect(screen.getByTestId("code-address").textContent).toBe("anna@example.com");
    expect(screen.getByTestId("code-address").closest("p")?.textContent).toBe(
      t.codeTextEmail.replace("{address}", "anna@example.com"),
    );
  });
});

describe("AC-01-49: language, address and logs", () => {
  it("AC-01-49: /verify is called with Accept-Language equal to the page language", async () => {
    for (const lang of ["uk", "en"] as const) {
      cleanup();
      window.sessionStorage.clear();
      const view = await toCodeStep(lang);
      setRoutes({ verify: [{ status: 500 }] });
      await user.type(field(view.t.codeLabel), "9926");
      await user.click(button(view.t.continue));
      await flush();
      expect(fetchMock.calls.at(-1)?.headers["Accept-Language"]).toBe(lang);
    }
  });

  for (const lang of ["uk", "en"] as const) {
    it(`AC-01-49: /logout is called with Accept-Language ${lang}`, async () => {
      setRoutes({ logout: [{ status: 204 }] });
      render(<SignOutButton lang={lang} />);
      await user.click(button(text(lang).account.signOut));
      await flush();
      expect(fetchMock.calls[0].headers["Accept-Language"]).toBe(lang);
    });
  }

  it("AC-01-49: the address does not change during a full sign-in, and nothing private is logged", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const before = window.location.href;
    setRoutes({ code: [SENT], verify: [{ status: 200, body: { accessToken: TOKEN } }] });
    const { t } = show();
    await sendPhone("en", "0501234567");
    expect(window.location.href).toBe(before);
    await user.type(field(t.codeLabel), "9926");
    await user.click(button(t.continue));
    await flush();
    expect(window.location.href).toBe(before);
    expect(navigate).toHaveBeenCalledWith("/en/account");
    const logged = JSON.stringify(spies.flatMap((s) => s.mock.calls));
    for (const secret of ["0501234567", "380501234567", "9926", TOKEN]) {
      expect(logged).not.toContain(secret);
    }
    expect(window.location.search + window.location.hash).toBe("");
  });
});

describe("AC-02-31: after a correct code", () => {
  for (const lang of ["uk", "en"] as const) {
    for (const [isNewUser, page] of [[true, "profile/about"], [false, "account"]] as const) {
      it(`AC-02-31: isNewUser ${isNewUser} opens /${lang}/${page}`, async () => {
        const { t } = await toCodeStep(lang);
        setRoutes({ verify: [{ status: 200, body: { accessToken: TOKEN, isNewUser } }] });
        await user.type(field(t.codeLabel), "9926");
        await user.click(button(t.continue));
        await flush();
        expect(navigate).toHaveBeenCalledExactlyOnceWith(`/${lang}/${page}`);
      });
    }
  }
});

describe("AC-01-50: colors", () => {
  it("AC-01-50: globals.css has the three new colors", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/--sun-tint:\s*#FFF1C7;/i);
    expect(css).toMatch(/--field-border:\s*#8A919C;/i);
    expect(css).toMatch(/--danger:\s*#B42318;/i);
  });
});

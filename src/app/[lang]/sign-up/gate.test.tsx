// @vitest-environment node
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { messages } from "@/i18n/messages";

vi.mock("next/font/google", () => ({ Manrope: () => ({ variable: "manrope" }) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/uk",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));
vi.mock("@/lib/auth/page-session", () => ({ currentSession: vi.fn() }));
vi.mock("../../globals.css", () => ({}));

import { currentSession } from "@/lib/auth/page-session";
import { AccountGate } from "../account/gate";
import { generateMetadata as accountMetadata } from "../account/page";
import { SignUpGate } from "./gate";
import { generateMetadata as signUpMetadata } from "./page";

const langs = ["uk", "en"] as const;
const user = { id: "u1", signInMethod: "telegram", phone: "+380501234567" };
type Session = Awaited<ReturnType<typeof currentSession>>;
const signedIn = { ok: true, user, tokenHash: "x" } as unknown as Session;
const failed = (error: "UNAUTHORIZED" | "ACCOUNT_REMOVED" | "SERVICE_UNAVAILABLE"): Session => ({
  ok: false,
  error,
});
const escape = (s: string) => s.replace(/'/g, "&#x27;");

const givenSession = (s: Session) => vi.mocked(currentSession).mockResolvedValue(s);

beforeEach(() => vi.mocked(currentSession).mockReset());

describe("AC-01-32: who sees what", () => {
  for (const lang of langs) {
    const m = messages[lang];

    it(`AC-01-32: /sign-up with the account sends to /${lang}/account (${lang})`, async () => {
      givenSession(signedIn);
      await expect(SignUpGate({ lang })).rejects.toThrow(`REDIRECT /${lang}/account`);
    });

    for (const error of ["UNAUTHORIZED", "ACCOUNT_REMOVED", "SERVICE_UNAVAILABLE"] as const) {
      it(`AC-01-32: /sign-up with ${error} shows the steps (${lang})`, async () => {
        givenSession(failed(error));
        const html = renderToStaticMarkup(await SignUpGate({ lang }));
        expect(html).toContain(m.signIn.phoneTitle);
        expect(html).toContain(m.signIn.send);
      });
    }

    it(`AC-01-32: /account with the account shows its three texts (${lang})`, async () => {
      givenSession(signedIn);
      const html = renderToStaticMarkup(await AccountGate({ lang }));
      expect(html).toMatch(new RegExp(`<h1[^>]*>${escape(m.account.title)}</h1>`));
      expect(html).toContain(escape(m.account.text));
      expect(html).toContain(`>${m.account.signOut}</button>`);
      expect(html).toContain(`aria-label="${m.language.label}"`);
    });

    for (const error of ["UNAUTHORIZED", "ACCOUNT_REMOVED"] as const) {
      it(`AC-01-32: /account with ${error} sends to /${lang}/sign-up (${lang})`, async () => {
        givenSession(failed(error));
        await expect(AccountGate({ lang })).rejects.toThrow(`REDIRECT /${lang}/sign-up`);
      });
    }

    it(`AC-01-32: /account with SERVICE_UNAVAILABLE shows the error instead of title, text and button (${lang})`, async () => {
      givenSession(failed("SERVICE_UNAVAILABLE"));
      const html = renderToStaticMarkup(await AccountGate({ lang }));
      expect(html).toContain(m.errors.SERVICE_UNAVAILABLE);
      expect(html).not.toContain("<h1");
      expect(html).not.toContain(escape(m.account.text));
      expect(html).not.toContain(m.account.signOut);
    });

    it(`AC-01-32: both pages have their tab titles, also in the 503 case (${lang})`, async () => {
      const params = Promise.resolve({ lang });
      givenSession(failed("SERVICE_UNAVAILABLE"));
      expect((await signUpMetadata({ params } as never)).title).toBe(m.signIn.tabTitle);
      expect((await accountMetadata({ params } as never)).title).toBe(m.account.title);
    });
  }

  it("AC-01-32: the old coming-soon texts are gone from both message files", () => {
    for (const lang of langs) {
      expect(messages[lang]).not.toHaveProperty("signUp");
    }
  });
});

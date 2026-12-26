import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy, config } from "./proxy";

function run(path: string, cookie?: string, headers: Record<string, string> = {}) {
  return proxy(
    new NextRequest(`http://localhost${path}`, {
      headers: { ...headers, ...(cookie !== undefined ? { cookie: `razom_lang=${cookie}` } : {}) },
    }),
  );
}
const location = (r: Response) => {
  const l = r.headers.get("location");
  return l ? new URL(l).pathname + new URL(l).search : null;
};

describe("language redirects", () => {
  it("AC-14-1: no cookie → /uk, even with Accept-Language: en", () => {
    const r = run("/", undefined, { "accept-language": "en" });
    expect(r.status).toBe(307);
    expect(location(r)).toBe("/uk");
  });

  it("AC-14-2: cookie en → /en", () => {
    expect(location(run("/", "en"))).toBe("/en");
  });

  it("AC-14-3: cookie fr or empty → /uk", () => {
    expect(location(run("/", "fr"))).toBe("/uk");
    expect(location(run("/", ""))).toBe("/uk");
  });

  it("AC-14-4: keeps path and query", () => {
    expect(location(run("/join?x=1"))).toBe("/uk/join?x=1");
  });

  it("AC-14-5: language in address wins, no redirect, no cookie set", () => {
    const r = run("/en", "uk");
    expect(r.headers.get("location")).toBeNull();
    expect(r.headers.get("set-cookie")).toBeNull();
  });

  it("AC-14-6: /api, /_next and files are not matched by the proxy", () => {
    const re = new RegExp(`^${config.matcher[0]}$`);
    for (const p of ["/api/health", "/_next/static/x.js", "/file.svg"]) {
      expect(re.test(p), p).toBe(false);
    }
    for (const p of ["/", "/join", "/uk/join", "/fr", "/apiary"]) {
      expect(re.test(p), p).toBe(true);
    }
  });

  it("EC-14-1: /fr and /EN are not languages", () => {
    expect(location(run("/fr"))).toBe("/uk/fr");
    expect(location(run("/EN"))).toBe("/uk/EN");
    expect(location(run("/fr", "en"))).toBe("/en/fr");
  });

  it("redirects are sent with Cache-Control: no-store", () => {
    expect(run("/").headers.get("cache-control")).toBe("no-store");
    expect(run("/join?x=1", "en").headers.get("cache-control")).toBe("no-store");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { languageCookie, switchPath } from "./config";
import { messages } from "./messages";

function flatten(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  return Object.entries(obj).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") acc[key] = v;
    else Object.assign(acc, flatten(v as Record<string, unknown>, key));
    return acc;
  }, {});
}

/** The translated words inside `{day, select, fri {Friday} ...}` are not placeholders. */
const withoutSelect = (text: string) => text.replace(/(select,)(?:\s*\w+\s*\{[^{}]*\})+/g, "$1");

const placeholders = (text: string) =>
  [...withoutSelect(text).matchAll(/\{\s*(\w+)/g)].map((m) => m[1]).sort().join(",");

describe("switch link and cookie", () => {
  it("AC-14-11: switch link keeps the path and query", () => {
    expect(switchPath("/uk/join", "?x=1", "en")).toBe("/en/join?x=1");
    expect(switchPath("/uk", "", "en")).toBe("/en");
  });

  it("AC-14-12: cookie text is exact", () => {
    expect(languageCookie("uk")).toBe("razom_lang=uk; Path=/; Max-Age=31536000; SameSite=Lax");
    expect(languageCookie("en")).toBe("razom_lang=en; Path=/; Max-Age=31536000; SameSite=Lax");
  });
});

describe("message files", () => {
  const uk = flatten(messages.uk);
  const en = flatten(messages.en);

  it("AC-14-14: same keys, no empty values, same placeholders", () => {
    const keys = new Set([...Object.keys(uk), ...Object.keys(en)]);
    for (const key of keys) {
      expect(key in uk, `key "${key}" missing in uk.json`).toBe(true);
      expect(key in en, `key "${key}" missing in en.json`).toBe(true);
      expect(uk[key].trim(), `key "${key}" empty in uk.json`).not.toBe("");
      expect(en[key].trim(), `key "${key}" empty in en.json`).not.toBe("");
      expect(placeholders(uk[key]), `placeholders differ for "${key}"`).toBe(placeholders(en[key]));
    }
  });

  it("AC-14-7: home texts match the spec table", () => {
    const t = (l: "uk" | "en") => createTranslator({ locale: l, messages: messages[l] });
    expect(t("uk")("home.tabTitle")).toBe("Razom — сніданки з новими людьми в Одесі");
    expect(t("uk")("home.title")).toBe("Сніданки з новими людьми в Одесі");
    expect(t("uk")("home.subtitle")).toBe("Невеликі компанії, спільні інтереси, одна кав'ярня у вихідний.");
    expect(t("uk")("home.signIn")).toBe("Увійти");
    expect(t("uk")("language.label")).toBe("Мова");
    expect(t("en")("home.tabTitle")).toBe("Razom — breakfast with new people in Odesa");
    expect(t("en")("home.title")).toBe("Breakfast with new people in Odesa");
    expect(t("en")("home.subtitle")).toBe("Small groups, shared interests, one café at the weekend.");
    expect(t("en")("home.signIn")).toBe("Sign in");
    expect(t("en")("language.label")).toBe("Language");
  });

  it("AC-14-9: both languages are named in their own language in both files", () => {
    for (const l of ["uk", "en"] as const) {
      expect(messages[l].language.uk).toBe("Українська");
      expect(messages[l].language.en).toBe("English");
    }
  });
});

describe("plurals", () => {
  it("AC-14-15: Ukrainian plural forms", () => {
    const t = createTranslator({
      locale: "uk",
      messages: { spots: "{count, plural, one {# місце} few {# місця} many {# місць} other {# місця}}" },
    });
    expect(t("spots", { count: 1 })).toBe("1 місце");
    expect(t("spots", { count: 2 })).toBe("2 місця");
    expect(t("spots", { count: 5 })).toBe("5 місць");
  });
});

describe("fonts", () => {
  it("AC-14-16: Manrope loads the cyrillic and latin subsets", () => {
    const src = readFileSync("src/app/[lang]/layout.tsx", "utf8");
    expect(src).toContain("Manrope(");
    expect(src).not.toMatch(/Geist/);
    const subsets = [...src.matchAll(/subsets:\s*\[([^\]]*)\]/g)];
    expect(subsets.length).toBeGreaterThan(0);
    for (const m of subsets) {
      expect(m[1]).toContain('"latin"');
      expect(m[1]).toContain('"cyrillic"');
    }
  });
});

describe("look", () => {
  it("AC-14-21: five colors, light only", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const colors = {
      "--ink": "#1C2333",
      "--ink-muted": "#5B6473",
      "--on-ink": "#FFFFFF",
      "--surface-raised": "#FFFFFF",
      "--surface-sunken": "#F2F3F5",
    };
    for (const [name, value] of Object.entries(colors)) {
      expect(css).toMatch(new RegExp(`${name}:\\s*${value};`, "i"));
    }
    expect(css).not.toContain("prefers-color-scheme");
    expect(css).toMatch(/color-scheme:\s*light/);
  });

  it("AC-14-20: logo file is copied unchanged", () => {
    expect(readFileSync("public/razom-logo.svg")).toEqual(readFileSync("specs/assets/razom-logo.svg"));
  });
});

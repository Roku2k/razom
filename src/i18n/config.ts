export const locales = ["uk", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "uk";

export const LANG_COOKIE = "razom_lang";
const COOKIE_MAX_AGE = 365 * 24 * 60 * 60;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}

/** The remembered language, or the default when the cookie is missing or invalid. */
export function languageFromCookie(value: string | undefined): Locale {
  return isLocale(value) ? value : defaultLocale;
}

/** The exact text written to document.cookie when a language is chosen. */
export function languageCookie(locale: Locale): string {
  return `${LANG_COOKIE}=${locale}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax`;
}

/** Link target for switching the current page (path + query) to another language. */
export function switchPath(pathname: string, search: string, locale: Locale): string {
  const segments = pathname.split("/");
  const rest = isLocale(segments[1]) ? segments.slice(2) : segments.slice(1);
  const path = `/${locale}${rest.length ? `/${rest.join("/")}` : ""}`;
  const query = search && search !== "?" ? (search.startsWith("?") ? search : `?${search}`) : "";
  return path + query;
}

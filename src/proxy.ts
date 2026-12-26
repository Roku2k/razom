import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { LANG_COOKIE, isLocale, languageFromCookie } from "@/i18n/config";

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1];

  if (isLocale(first)) return NextResponse.next();

  const locale = languageFromCookie(request.cookies.get(LANG_COOKIE)?.value);
  const url = request.nextUrl.clone();
  url.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;
  const response = NextResponse.redirect(url, 307);
  // The target depends on the cookie, so it must not be shared between users.
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export const config = {
  // Skip /api, /_next and anything with a file extension.
  matcher: ["/((?!api(?:/|$)|_next(?:/|$)|.*\\..*).*)"],
};

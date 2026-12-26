import { createTranslator } from "next-intl";
import type { Locale } from "./config";
import uk from "../../messages/uk.json";
import en from "../../messages/en.json";

export const messages = { uk, en } satisfies Record<Locale, typeof uk>;

export function getTranslator(locale: Locale) {
  return createTranslator({ locale, messages: messages[locale] });
}

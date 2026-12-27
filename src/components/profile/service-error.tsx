import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

/** The only text of a page when the database cannot be reached. */
export function ServiceError({ lang }: { lang: Locale }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
      <p role="alert" className="text-base font-semibold text-danger">
        {getTranslator(lang)("errors.SERVICE_UNAVAILABLE")}
      </p>
    </div>
  );
}

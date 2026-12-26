"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { languageCookie, locales, switchPath, type Locale } from "@/i18n/config";

type Props = {
  locale: Locale;
  label: string;
  names: Record<Locale, string>;
};

function Links({
  locale,
  names,
  search,
}: Pick<Props, "locale" | "names"> & { search: string }) {
  const pathname = usePathname();
  return (
    <ul className="flex gap-4">
      {locales.map((target) => (
        <li key={target}>
          <a
            href={switchPath(pathname, search, target)}
            hrefLang={target}
            lang={target}
            aria-current={target === locale ? "true" : undefined}
            className="underline aria-[current=true]:font-semibold aria-[current=true]:no-underline"
            onClick={() => {
              document.cookie = languageCookie(target);
            }}
          >
            {names[target]}
          </a>
        </li>
      ))}
    </ul>
  );
}

function WithQuery(props: Pick<Props, "locale" | "names">) {
  return <Links {...props} search={useSearchParams().toString()} />;
}

export function LanguageSwitch({ locale, label, names }: Props) {
  return (
    <nav aria-label={label}>
      <Suspense fallback={<Links locale={locale} names={names} search="" />}>
        <WithQuery locale={locale} names={names} />
      </Suspense>
    </nav>
  );
}

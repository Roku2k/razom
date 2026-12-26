"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { languageCookie, locales, switchPath, type Locale } from "@/i18n/config";

type Props = {
  locale: Locale;
  label: string;
  names: Record<Locale, string>;
  shortNames: Record<Locale, string>;
};

function Links({
  locale,
  names,
  shortNames,
  search,
}: Omit<Props, "label"> & { search: string }) {
  const pathname = usePathname();
  return (
    <ul className="flex rounded-full bg-surface-sunken p-1">
      {locales.map((target) => (
        <li key={target}>
          <a
            href={switchPath(pathname, search, target)}
            hrefLang={target}
            lang={target}
            aria-current={target === locale ? "true" : undefined}
            aria-label={`${shortNames[target]}, ${names[target]}`}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-full px-3 text-[13px] font-bold text-ink-muted aria-[current=true]:bg-surface-raised aria-[current=true]:text-ink"
            onClick={() => {
              document.cookie = languageCookie(target);
            }}
          >
            {shortNames[target]}
          </a>
        </li>
      ))}
    </ul>
  );
}

function WithQuery(props: Omit<Props, "label">) {
  return <Links {...props} search={useSearchParams().toString()} />;
}

export function LanguageSwitch({ label, ...rest }: Props) {
  return (
    <nav aria-label={label}>
      <Suspense fallback={<Links {...rest} search="" />}>
        <WithQuery {...rest} />
      </Suspense>
    </nav>
  );
}

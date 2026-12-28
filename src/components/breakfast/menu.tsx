import type { ReactNode } from "react";
import { GroupIcon, HomeIcon, PersonIcon } from "@/components/profile/icons";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

const itemClass = "flex min-h-14 min-w-20 flex-col items-center justify-center gap-1 text-xs";
const HINT_ID = "menu-group-hint";

/** The menu of the signed-in pages (spec 05-join-screens, section 4). It stays in view and takes its own space at the end. */
export function Menu({
  lang,
  current,
  hasGroup,
}: {
  lang: Locale;
  current: "home" | "group" | "profile";
  hasGroup: boolean;
}) {
  const t = getTranslator(lang);
  // Plain links: every page opens with a full page load.
  const link = (name: typeof current, page: string, icon: ReactNode) => (
    <a
      href={`/${lang}/${page}`}
      aria-current={name === current ? "page" : undefined}
      className={`${itemClass} ${name === current ? "font-extrabold" : "font-semibold text-ink-muted"}`}
    >
      {icon}
      {t(`menu.${name}`)}
    </a>
  );
  return (
    <nav
      aria-label={t("menu.label")}
      className="sticky bottom-0 -mx-6 mt-7 flex items-center justify-around border-t border-surface-sunken bg-surface-raised py-2"
    >
      {link("home", "home", <HomeIcon />)}
      {hasGroup ? (
        link("group", "group", <GroupIcon />)
      ) : (
        <span role="link" aria-disabled="true" aria-describedby={HINT_ID} className={`${itemClass} font-semibold text-ink-muted opacity-50`}>
          <GroupIcon />
          {t("menu.group")}
        </span>
      )}
      {link("profile", "account", <PersonIcon />)}
      {!hasGroup && (
        <span id={HINT_ID} hidden>
          {t("menu.groupDisabled")}
        </span>
      )}
    </nav>
  );
}

import { notFound } from "next/navigation";
import { LanguageSwitch } from "@/components/language-switch";
import { isLocale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = getTranslator(lang);

  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center gap-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">{t("home.title")}</h1>
      <p className="text-lg">{t("home.subtitle")}</p>
      <LanguageSwitch
        locale={lang}
        label={t("language.label")}
        names={{ uk: t("language.uk"), en: t("language.en") }}
      />
    </main>
  );
}

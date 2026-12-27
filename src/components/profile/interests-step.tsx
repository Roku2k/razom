"use client";

import { useState } from "react";
import type { Locale } from "@/i18n/config";
import { INTEREST_GROUPS, INTERESTS } from "@/lib/profile/lists";
import { ErrorText } from "./error-text";
import { StepFrame } from "./step-frame";
import { chipClass, labelClass, primaryClass } from "./styles";
import { described, errorId, fieldId, FORM_ERROR_ID, SUBMIT_ID, useStepForm } from "./use-step-form";

const MOST = 7;
const FIELDS = ["interests"] as const;

/** Step 2: interests (spec 02-profile-screens, section 6). */
export function InterestsStep({ lang, saved }: { lang: Locale; saved: string[] }) {
  const form = useStepForm({ lang, fields: FIELDS, next: `/${lang}/profile/icebreakers` });
  const { t, errors } = form;
  /** In the order they were chosen. */
  const [chosen, setChosen] = useState(saved);

  function toggle(id: string) {
    setChosen(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
    form.clearErrors("interests");
  }

  function submit() {
    if (form.saving) return;
    const changes = form.check({ interests: chosen });
    if (changes) void form.save(changes);
  }

  return (
    <StepFrame
      lang={lang}
      step={2}
      title={t("profile.interestsTitle")}
      text={t("profile.interestsText")}
      back={`/${lang}/profile/about`}
      saving={form.saving}
      onSubmit={submit}
      footer={
        <>
          <p role="status" className="text-center text-sm font-semibold">
            {t("profile.count", { count: chosen.length })}
          </p>
          <ErrorText id={errorId("interests")} text={errors.interests} />
          <ErrorText id={FORM_ERROR_ID} text={form.formError} />
          <button
            type="submit"
            id={SUBMIT_ID}
            disabled={form.saving}
            aria-describedby={form.formError && FORM_ERROR_ID}
            className={`${primaryClass} mt-3`}
          >
            {form.saving ? t("profile.saving") : t("profile.continue")}
          </button>
        </>
      }
    >
      <div
        id={fieldId("interests")}
        role="group"
        aria-label={t("profile.interestsTitle")}
        tabIndex={-1}
        {...described(errors.interests, errorId("interests"))}
        className="flex flex-col gap-5 outline-none"
      >
        {INTEREST_GROUPS.map((group) => (
          <div key={group} role="group" aria-labelledby={`interest-group-${group}`}>
            <p id={`interest-group-${group}`} className={labelClass}>
              {t(`interestGroups.${group}`)}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {INTERESTS.filter((interest) => interest.group === group).map(({ id }) => {
                const on = chosen.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={on}
                    disabled={!on && chosen.length >= MOST}
                    onClick={() => toggle(id)}
                    className={`${chipClass} ${on ? "border-sun bg-sun" : "border-field-border disabled:opacity-50"}`}
                  >
                    {t(`interests.${id}` as "interests.running")}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </StepFrame>
  );
}

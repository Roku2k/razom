"use client";

import { useState } from "react";
import type { Locale } from "@/i18n/config";
import { tidy } from "@/lib/profile/fields";
import { limitText, nextQuestion, startCards, type Card } from "@/lib/profile/icebreaker-cards";
import { navigate } from "@/lib/navigate";
import { ErrorText } from "./error-text";
import { SwapIcon } from "./icons";
import { StepFrame } from "./step-frame";
import { inputClass, labelClass, linkClass, primaryClass } from "./styles";
import { described, errorId, fieldId, FORM_ERROR_ID, SUBMIT_ID, useStepForm } from "./use-step-form";

const JOB_MAX = 80;
const ANSWER_MAX = 120;
const FIELDS = ["jobLine", "icebreakers"] as const;

/** Step 3: job line and icebreakers (spec 02-profile-screens, section 7). */
export function IcebreakersStep({
  lang,
  jobLine,
  icebreakers,
}: {
  lang: Locale;
  jobLine: string | null;
  icebreakers: { questionId: string; answer: string }[];
}) {
  const account = `/${lang}/account`;
  const form = useStepForm({ lang, fields: FIELDS, next: account });
  const { t, errors } = form;
  const [job, setJob] = useState(jobLine ?? "");
  const [cards, setCards] = useState(() => startCards(icebreakers));

  function changeCard(index: number, change: Partial<Card>) {
    setCards(cards.map((card, i) => (i === index ? { ...card, ...change } : card)));
    form.clearErrors("icebreakers");
  }

  function submit() {
    if (form.saving) return;
    const changes = form.check({ jobLine: job, icebreakers: cards.filter((card) => tidy(card.answer) !== "") });
    if (changes) void form.save(changes);
  }

  return (
    <StepFrame
      lang={lang}
      step={3}
      title={t("profile.icebreakersTitle")}
      text={t("profile.icebreakersText")}
      back={`/${lang}/profile/interests`}
      saving={form.saving}
      onSubmit={submit}
      footer={
        <>
          <ErrorText id={FORM_ERROR_ID} text={form.formError} />
          <button
            type="submit"
            id={SUBMIT_ID}
            disabled={form.saving}
            aria-describedby={form.formError && FORM_ERROR_ID}
            className={`${primaryClass} mt-3`}
          >
            {form.saving ? t("profile.saving") : t("profile.done")}
          </button>
          <button type="button" disabled={form.saving} onClick={() => navigate(account)} className={linkClass}>
            {t("profile.skip")}
          </button>
        </>
      }
    >
      <div>
        <label htmlFor={fieldId("jobLine")} className={labelClass}>
          {t("profile.jobLabel")}
        </label>
        <input
          id={fieldId("jobLine")}
          type="text"
          placeholder={t("profile.jobPlaceholder")}
          value={job}
          onChange={(event) => {
            setJob(limitText(job, event.target.value, JOB_MAX));
            form.clearErrors("jobLine");
          }}
          {...described(errors.jobLine, errorId("jobLine"))}
          className={`${inputClass} mt-2 h-13`}
        />
        <ErrorText id={errorId("jobLine")} text={errors.jobLine} />
      </div>

      {cards.map((card, index) => {
        const id = index === 0 ? fieldId("icebreakers") : `${fieldId("icebreakers")}-2`;
        const countId = `${id}-count`;
        return (
          <div key={index}>
            <div className="rounded-2xl bg-sun-soft p-3.5">
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={id} className="min-w-0 text-sm font-bold">
                  {t(`icebreakers.${card.questionId}`)}
                </label>
                <button
                  type="button"
                  aria-label={t("profile.otherQuestionLabel")}
                  onClick={() =>
                    changeCard(index, { questionId: nextQuestion(card.questionId, cards[1 - index].questionId) })
                  }
                  className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-surface-raised px-3 text-[13px] font-bold"
                >
                  <SwapIcon />
                  {t("profile.otherQuestion")}
                </button>
              </div>
              <textarea
                id={id}
                rows={2}
                placeholder={t(`icebreakerHints.${card.questionId}`)}
                value={card.answer}
                onChange={(event) => changeCard(index, { answer: limitText(card.answer, event.target.value, ANSWER_MAX) })}
                {...described(errors.icebreakers, errorId("icebreakers"), countId)}
                className={`${inputClass} mt-2.5 block resize-none py-3`}
              />
              <p id={countId} className="mt-2 text-right text-[13px] text-ink-muted">
                {`${[...card.answer].length} / ${ANSWER_MAX}`}
              </p>
            </div>
            {index === 1 && <ErrorText id={errorId("icebreakers")} text={errors.icebreakers} />}
          </div>
        );
      })}
    </StepFrame>
  );
}

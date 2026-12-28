"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import type { Locale } from "@/i18n/config";
import { birthDateFromIso, birthDateToIso, editBirthDate } from "@/lib/profile/birth-date";
import type { Changes } from "@/lib/profile/fields";
import { clearKept, keep, loadKept, type AboutValues } from "@/lib/profile/kept-values";
import { BirthDatePanel } from "./birth-date-panel";
import { SignOutButton } from "@/components/sign-in/sign-out-button";
import { ErrorText } from "./error-text";
import { PhotoField } from "./photo-field";
import { StepFrame } from "./step-frame";
import { inputClass, labelClass, primaryClass } from "./styles";
import { described, errorId, fieldId, FORM_ERROR_ID, SUBMIT_ID, useStepForm, type Field } from "./use-step-form";

export type AboutProfile = {
  id: string;
  firstName: string | null;
  /** `YYYY-MM-DD`. A saved birth date cannot be changed. */
  birthDate: string | null;
  /** A saved gender cannot be changed. */
  gender: string | null;
  /** Only for an account that signs in by Telegram; otherwise the field is not on the page. */
  email?: string | null;
  photoUrl: string | null;
  /** True when nothing of the profile is missing. */
  finished: boolean;
};

const FIELDS: readonly Field[] = ["photo", "firstName", "birthDate", "gender", "email"];
const HINT_ID = "profile-birthDate-hint";
const GENDER_HINT_ID = "profile-gender-hint";

/** Step 1: about you (spec 02-profile-screens, section 5). */
export function AboutStep({ lang, profile }: { lang: Locale; profile: AboutProfile }) {
  const hasEmail = profile.email !== undefined;
  const locked = profile.birthDate !== null;
  const savedGender = profile.gender === "female" || profile.gender === "male" ? profile.gender : null;
  const savedDate = profile.birthDate === null ? "" : birthDateFromIso(profile.birthDate);

  const form = useStepForm({ lang, fields: FIELDS, next: `/${lang}/profile/interests` });
  const { t, errors } = form;
  const [values, setValues] = useState<AboutValues>({
    firstName: profile.firstName ?? "",
    birthDate: savedDate,
    gender: savedGender,
    email: profile.email ?? "",
  });
  const [photoUrl, setPhotoUrl] = useState(profile.photoUrl);
  const [sendingPhoto, setSendingPhoto] = useState(false);
  /** The checked values while the panel is open. */
  const [toConfirm, setToConfirm] = useState<Changes | null>(null);

  // Comes back to what was typed last. After the first render, so the server's HTML still matches.
  useEffect(() => {
    const kept = loadKept(profile.id);
    if (kept) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore from sessionStorage
      setValues({ ...kept, birthDate: locked ? savedDate : kept.birthDate, gender: savedGender ?? kept.gender });
    }
  }, [profile.id, locked, savedDate, savedGender]);

  function change<K extends keyof AboutValues>(field: K, value: AboutValues[K]) {
    const next = { ...values, [field]: value };
    setValues(next);
    keep(profile.id, next);
    form.clearErrors(field);
  }

  function changeBirthDate(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const { inputType } = event.nativeEvent as InputEvent;
    const kind =
      inputType === "deleteContentForward"
        ? "forward"
        : !inputType || inputType === "insertReplacementText"
          ? "autofill"
          : "edit";
    const edit = editBirthDate(values.birthDate, input.value, input.selectionStart ?? input.value.length, kind);
    // Written here, because the cursor would jump to the end if React changed the text later.
    input.value = edit.shown;
    input.setSelectionRange(edit.cursor, edit.cursor);
    change("birthDate", edit.shown);
  }

  function submit() {
    if (sendingPhoto || form.saving || toConfirm) return;
    const changes = form.check(
      {
        firstName: values.firstName,
        ...(locked ? {} : { birthDate: birthDateToIso(values.birthDate) }),
        ...(savedGender ? {} : { gender: values.gender }),
        ...(hasEmail ? { email: values.email } : {}),
      },
      photoUrl ? {} : { photo: t("profile.photoMissing") },
    );
    if (!changes) return;
    if (locked) void form.save(changes, { saved: clearKept });
    else setToConfirm(changes);
  }

  return (
    <>
      <StepFrame
        lang={lang}
        step={1}
        title={t("profile.aboutTitle")}
        text={t("profile.aboutText")}
        back={profile.finished ? `/${lang}/account` : `/${lang}`}
        saving={form.saving}
        covered={toConfirm !== null}
        onSubmit={submit}
        footer={
          <>
            <ErrorText id={FORM_ERROR_ID} text={form.formError} />
            <button
              type="submit"
              id={SUBMIT_ID}
              disabled={form.saving || sendingPhoto}
              aria-describedby={form.formError && FORM_ERROR_ID}
              className={`${primaryClass} mt-3`}
            >
              {form.saving ? t("profile.saving") : t("profile.continue")}
            </button>
            {/* `/account`, which has this link too, opens only with a finished profile. */}
            {!profile.finished && <SignOutButton lang={lang} disabled={form.saving} />}
          </>
        }
      >
        <PhotoField
          lang={lang}
          url={photoUrl}
          missing={errors.photo}
          sending={sendingPhoto}
          onSending={(sending) => {
            setSendingPhoto(sending);
            if (sending) form.clearErrors("photo");
          }}
          onSaved={setPhotoUrl}
        />

        <div>
          <label htmlFor={fieldId("firstName")} className={labelClass}>
            {t("profile.firstName")}
          </label>
          <input
            id={fieldId("firstName")}
            type="text"
            autoComplete="given-name"
            placeholder={t("profile.firstNamePlaceholder")}
            value={values.firstName}
            onChange={(event) => change("firstName", event.target.value)}
            {...described(errors.firstName, errorId("firstName"))}
            className={`${inputClass} mt-2 h-13`}
          />
          <ErrorText id={errorId("firstName")} text={errors.firstName} />
        </div>

        <div>
          <label htmlFor={fieldId("birthDate")} className={labelClass}>
            {t("profile.birthDate")}
          </label>
          <input
            id={fieldId("birthDate")}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            placeholder={t("profile.birthDatePlaceholder")}
            value={values.birthDate}
            readOnly={locked}
            onChange={changeBirthDate}
            {...described(errors.birthDate, errorId("birthDate"), HINT_ID)}
            className={`${inputClass} mt-2 h-13 read-only:bg-surface-sunken read-only:text-ink-muted`}
          />
          <p id={HINT_ID} className="mt-2 text-[13px] text-ink-muted">
            {locked ? t("profile.birthDateLocked") : t("profile.birthDateHint")}
          </p>
          <ErrorText id={errorId("birthDate")} text={errors.birthDate} />
        </div>

        <div role="group" aria-labelledby="profile-gender-label" {...described(errors.gender, errorId("gender"), GENDER_HINT_ID)}>
          <p id="profile-gender-label" className={labelClass}>
            {t("profile.gender")}
          </p>
          <div className="mt-2 grid grid-cols-2 gap-2.5">
            {(["female", "male"] as const).map((gender, index) => (
              <button
                key={gender}
                id={index === 0 ? fieldId("gender") : undefined}
                type="button"
                disabled={savedGender !== null}
                aria-pressed={values.gender === gender}
                onClick={() => change("gender", gender)}
                className={`min-h-13 rounded-2xl border px-3 text-base font-semibold ${
                  values.gender === gender
                    ? "border-sun bg-sun"
                    : errors.gender
                      ? "border-danger"
                      : savedGender
                        ? "border-field-border bg-surface-sunken text-ink-muted"
                        : "border-field-border"
                }`}
              >
                {t(`profile.${gender}`)}
              </button>
            ))}
          </div>
          <p id={GENDER_HINT_ID} className="mt-2 text-[13px] text-ink-muted">
            {savedGender ? t("profile.genderLocked") : t("profile.genderHint")}
          </p>
          <ErrorText id={errorId("gender")} text={errors.gender} />
        </div>

        {hasEmail && (
          <div>
            <label htmlFor={fieldId("email")} className={labelClass}>
              {t("profile.email")}
            </label>
            <input
              id={fieldId("email")}
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder={t("signIn.emailPlaceholder")}
              value={values.email}
              onChange={(event) => change("email", event.target.value)}
              {...described(errors.email, errorId("email"))}
              className={`${inputClass} mt-2 h-13`}
            />
            <ErrorText id={errorId("email")} text={errors.email} />
          </div>
        )}
      </StepFrame>

      {toConfirm?.birthDate && (
        <BirthDatePanel
          lang={lang}
          birthDate={toConfirm.birthDate}
          saving={form.saving}
          onYes={() => void form.save(toConfirm, { saved: clearKept, failed: () => setToConfirm(null) })}
          onNo={() => {
            setToConfirm(null);
            form.focusField("birthDate");
          }}
        />
      )}
    </>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { navigate } from "@/lib/navigate";
import { saveProfile } from "@/lib/profile/api";
import { checkBirthDate, validateChanges, type Changes } from "@/lib/profile/fields";

export type Field = "photo" | "firstName" | "birthDate" | "gender" | "email" | "interests" | "jobLine" | "icebreakers";
type Errors = Partial<Record<Field, string>>;

/** The element that gets the focus when the field has an error. */
export const fieldId = (field: Field) => `profile-${field}`;
export const errorId = (field: Field) => `profile-${field}-error`;
export const FORM_ERROR_ID = "profile-form-error";
export const SUBMIT_ID = "profile-submit";

const LOCKED: Record<string, Field> = { BIRTHDATE_LOCKED: "birthDate", GENDER_LOCKED: "gender", EMAIL_LOCKED: "email" };

/**
 * Checking and saving, the same for the three steps (spec 02-profile-screens, section 4).
 * `fields` are the fields on the page, in their order from top to bottom.
 */
export function useStepForm({ lang, fields, next }: { lang: Locale; fields: readonly Field[]; next: string }) {
  const t = useMemo(() => getTranslator(lang), [lang]);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  const running = useRef(false);

  // After the render, because a field cannot get the focus while it is disabled.
  useEffect(() => {
    // The page does not jump away from an error above the button (step 2).
    if (focus) document.getElementById(focus.id)?.focus({ preventScroll: focus.id === fieldId("interests") });
  }, [focus]);

  function showErrors(found: Errors) {
    setErrors(found);
    const first = fields.find((field) => found[field]);
    if (first) setFocus({ id: fieldId(first) });
  }

  /**
   * The tidied values with the same rules as the server, or null after showing the errors.
   * `found` are errors that the page found itself.
   */
  function check(values: Partial<Record<Field, unknown>>, found: Errors = {}): Changes | null {
    const { changes, problems, birthDateOk } = validateChanges(values);
    if (birthDateOk && checkBirthDate(values.birthDate) === "age") {
      problems.push({ field: "birthDate", key: "fieldErrors.age" });
    }
    setFormError(false);
    const all = { ...found, ...Object.fromEntries(problems.map((p) => [p.field, t(p.key as "fieldErrors.age")])) };
    showErrors(all);
    return Object.keys(all).length === 0 ? changes : null;
  }

  /** Sends one `PATCH /me`. After 200 the next page opens and this one stays locked until then. */
  async function save(changes: Changes, on: { saved?: () => void; failed?: () => void } = {}) {
    if (running.current) return;
    running.current = true;
    setSaving(true);
    setFormError(false);
    const answer = await saveProfile(lang, changes);
    if (answer?.status === 200) {
      on.saved?.();
      navigate(next);
      return;
    }
    if (answer?.status === 401 || answer?.status === 403) {
      navigate(`/${lang}/sign-up`);
      return;
    }
    const found: Errors = {};
    if (answer?.status === 400 && answer.fields) {
      for (const field of fields) if (answer.fields[field]) found[field] = answer.fields[field];
    } else if (answer?.status === 409 && answer.code) {
      const field = LOCKED[answer.code];
      if (field && fields.includes(field)) found[field] = t(`errors.${answer.code}` as "errors.EMAIL_LOCKED");
    }
    running.current = false;
    setSaving(false);
    on.failed?.();
    if (Object.keys(found).length > 0) {
      showErrors(found);
    } else {
      setFormError(true);
      setFocus({ id: SUBMIT_ID });
    }
  }

  function clearErrors(...changed: Field[]) {
    setFormError(false);
    setErrors((old) => {
      const left = { ...old };
      for (const field of changed) delete left[field];
      return left;
    });
  }

  return {
    t,
    errors,
    formError: formError ? t("errors.SERVICE_UNAVAILABLE") : undefined,
    saving,
    check,
    save,
    clearErrors,
    focusField: (field: Field) => setFocus({ id: fieldId(field) }),
  };
}

/** The attributes that link a field to its error and its hint. */
export function described(error: string | undefined, id: string, ...others: string[]) {
  const ids = [error && id, ...others].filter(Boolean).join(" ");
  return { "aria-invalid": error ? (true as const) : undefined, "aria-describedby": ids || undefined };
}

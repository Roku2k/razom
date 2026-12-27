"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PageShell } from "@/components/page-shell";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { postAuth, type ApiAnswer } from "@/lib/sign-in/api";
import {
  cleanEmail,
  cleanPhone,
  displayPhone,
  formatCountdown,
  isValidEmail,
  isValidPhone,
  onlyCodeDigits,
} from "@/lib/sign-in/format";
import { navigate } from "@/lib/navigate";
import {
  clearSaved,
  loadSaved,
  save,
  type Flow,
  type LastCode,
  type LockError,
} from "@/lib/sign-in/storage";
import { ChevronIcon, EnvelopeIcon, TelegramIcon } from "./icons";

type Step = "phone" | "email" | "code";
type CodeError = { kind: "wrong"; left: number } | { kind: "error"; code: string };

const PHONE_START = "+380 ";
/** After this long the saved code step is not opened any more (spec 5.3). */
const SAVED_CODE_MAX_AGE_MS = 10 * 60 * 1000;
const DEFAULT_RESEND_SECONDS = 60;
const FIELD_ERRORS = ["INVALID_PHONE", "INVALID_EMAIL", "VALIDATION_ERROR"];
const LOCKS: readonly string[] = ["CODE_EXPIRED", "TOO_MANY_ATTEMPTS", "ACCOUNT_REMOVED"];
const KNOWN_ERRORS = [
  ...FIELD_ERRORS,
  "NO_TELEGRAM",
  "TOO_MANY_REQUESTS",
  "INVALID_CODE",
  "TOO_MANY_ATTEMPTS",
  "CODE_EXPIRED",
  "ACCOUNT_REMOVED",
  "UNAUTHORIZED",
  "SERVICE_UNAVAILABLE",
];
const ADDRESS_MARK = "";

const inputClass =
  "h-14 w-full rounded-2xl border border-field-border bg-surface-raised px-4 text-base text-ink aria-[invalid=true]:border-danger";
const primaryButton =
  "flex h-14 w-full items-center justify-center rounded-2xl bg-ink text-base font-bold text-on-ink disabled:opacity-60";
const linkButton =
  "mt-4 flex min-h-11 w-full items-center justify-center text-sm font-semibold underline underline-offset-4";

export function SignInFlow({ lang }: { lang: Locale }) {
  const t = useMemo(() => getTranslator(lang), [lang]);

  const [step, setStep] = useState<Step>("phone");
  const [phone, setPhone] = useState(PHONE_START);
  const [email, setEmail] = useState("");
  const [last, setLast] = useState<LastCode | null>(null);
  const [lock, setLock] = useState<LockError | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [noTelegram, setNoTelegram] = useState(false);
  const [retryUntil, setRetryUntil] = useState<number | null>(null);
  const [busy, setBusy] = useState<"send" | "verify" | "resend" | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<CodeError | null>(null);
  const [resent, setResent] = useState(false);
  const [codeFocused, setCodeFocused] = useState(false);
  const [now, setNow] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [focusSeq, setFocusSeq] = useState(0);
  const [selectSeq, setSelectSeq] = useState(0);

  const busyRef = useRef(false);
  const mounted = useRef(false);
  const finished = useRef(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // Comes back to the saved step. Done after the first render, so the server's HTML still matches.
  useEffect(() => {
    mounted.current = true;
    const saved = loadSaved();
    const current = Date.now();
    if (saved) {
      let target = saved.step;
      if (target === "code") {
        if (!saved.last) target = "phone";
        else if (current - saved.last.sentAt > SAVED_CODE_MAX_AGE_MS) {
          target = saved.last.flow === "telegram" ? "phone" : "email";
        }
      }
      /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from sessionStorage */
      setPhone(saved.phone);
      setEmail(saved.email);
      setLast(saved.last);
      setLock(saved.lock);
      setStep(target);
    }
    setNow(current);
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!hydrated || finished.current) return;
    save({ step, phone, email, last, lock });
  }, [hydrated, step, phone, email, last, lock]);

  // When a step opens, the keyboard focus moves to its field.
  useEffect(() => {
    if (!hydrated) return;
    const field = step === "code" ? codeRef.current : step === "email" ? emailRef.current : phoneRef.current;
    field?.focus();
  }, [hydrated, step, focusSeq]);

  // After a wrong code the digits stay, all selected, with the focus in the field.
  useEffect(() => {
    if (selectSeq === 0) return;
    codeRef.current?.focus();
    codeRef.current?.select();
  }, [selectSeq]);

  const waiting =
    (retryUntil !== null && retryUntil > now) ||
    (step === "code" && last !== null && last.waitUntil > now);
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [waiting]);

  function begin(kind: "send" | "verify" | "resend"): boolean {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(kind);
    setNow(Date.now());
    return true;
  }
  function end() {
    busyRef.current = false;
    setBusy(null);
    setNow(Date.now());
  }
  function openStep(target: Step) {
    setStep(target);
    setFocusSeq((n) => n + 1);
  }
  function clearFieldMessages() {
    setFieldError(null);
    setNoTelegram(false);
    setRetryUntil(null);
  }

  const flow: Flow = step === "email" ? "email" : "telegram";
  const codeFlow: Flow = last?.flow ?? "telegram";

  function body(f: Flow, address: string): Record<string, string> {
    return f === "telegram" ? { phone: address } : { email: address };
  }

  /** The "Send code" press of 5.1. */
  async function submitAddress() {
    if (busyRef.current) return;
    const address = flow === "telegram" ? cleanPhone(phone) : cleanEmail(email);
    const valid = flow === "telegram" ? isValidPhone(address) : isValidEmail(address);
    clearFieldMessages();
    if (!valid) {
      setFieldError(flow === "telegram" ? "INVALID_PHONE" : "INVALID_EMAIL");
      return;
    }
    const current = Date.now();
    if (last && last.flow === flow && last.address === address && last.waitUntil > current) {
      // The same code is still waiting: no new request.
      setNow(current);
      setCode("");
      setCodeError(null);
      setResent(false);
      openStep("code");
      return;
    }
    if (!begin("send")) return;
    const answer = await postAuth("code", lang, body(flow, address));
    if (!mounted.current) return;
    const after = Date.now();
    if (answer?.status === 200) {
      const wait = (answer.resendAfter ?? DEFAULT_RESEND_SECONDS) * 1000;
      setLast({ flow, address, sentAt: after, waitUntil: after + wait });
      setLock(null);
      setCode("");
      setCodeError(null);
      setResent(false);
      openStep("code");
    } else if (answer?.status === 400 && answer.code && FIELD_ERRORS.includes(answer.code)) {
      setFieldError(answer.code);
    } else if (answer?.status === 422 && answer.code === "NO_TELEGRAM") {
      setNoTelegram(true);
    } else if (answer?.status === 429 && answer.code === "TOO_MANY_REQUESTS") {
      setRetryUntil(after + (answer.retryAfter ?? DEFAULT_RESEND_SECONDS) * 1000);
    } else {
      setFieldError("SERVICE_UNAVAILABLE");
    }
    end();
  }

  /** The "Continue" press of 5.2. */
  async function verify() {
    if (!last || lock || code.length !== 4 || busyRef.current) return;
    if (!begin("verify")) return;
    const answer = await postAuth("verify", lang, { ...body(last.flow, last.address), code });
    if (!mounted.current) return;
    if (answer?.status === 200) {
      // The token is in a cookie that the page cannot read. Nothing is kept here.
      finished.current = true;
      clearSaved();
      navigate(answer.isNewUser ? `/${lang}/profile/about` : `/${lang}/account`);
      return;
    }
    if (answer?.status === 400 && answer.code === "INVALID_CODE") {
      setCodeError({ kind: "wrong", left: answer.attemptsLeft ?? 0 });
      setSelectSeq((n) => n + 1);
    } else if (answer?.code && LOCKS.includes(answer.code) && [410, 429, 403].includes(answer.status)) {
      setLock(answer.code as LockError);
      setCode("");
      setCodeError(null);
    } else {
      setCodeError({ kind: "error", code: "SERVICE_UNAVAILABLE" });
    }
    end();
  }

  /** "Send a new code" of 5.2. */
  async function resend() {
    if (!last || !begin("resend")) return;
    const answer: ApiAnswer | null = await postAuth("code", lang, body(last.flow, last.address));
    if (!mounted.current) return;
    const after = Date.now();
    if (answer?.status === 200) {
      const wait = (answer.resendAfter ?? DEFAULT_RESEND_SECONDS) * 1000;
      setLast({ ...last, sentAt: after, waitUntil: after + wait });
      setLock(null);
      setCode("");
      setCodeError(null);
      setResent(true);
      setFocusSeq((n) => n + 1);
    } else if (answer?.status === 429 && answer.code === "TOO_MANY_REQUESTS") {
      setLast({ ...last, waitUntil: after + (answer.retryAfter ?? DEFAULT_RESEND_SECONDS) * 1000 });
    } else {
      const known = answer?.code && KNOWN_ERRORS.includes(answer.code) ? answer.code : "SERVICE_UNAVAILABLE";
      setCodeError({ kind: "error", code: known });
    }
    end();
  }

  function switchFlow(target: Step) {
    clearFieldMessages();
    openStep(target);
  }

  /** Back button and "Change number/email": the value stays in the field. */
  function backToAddress() {
    clearFieldMessages();
    openStep(codeFlow === "telegram" ? "phone" : "email");
  }

  const errorText = (code: string) => t(`errors.${code}` as "errors.SERVICE_UNAVAILABLE");
  const countdown = (until: number) => formatCountdown((until - now) / 1000);

  const sending = busy === "send";
  const retryActive = retryUntil !== null && retryUntil > now;
  const resendReady = last !== null && last.waitUntil <= now;
  const shownCodeError: CodeError | null = codeError ?? (lock ? { kind: "error", code: lock } : null);
  const wrong = shownCodeError?.kind === "wrong";

  const Icon = step === "code" ? (codeFlow === "telegram" ? TelegramIcon : EnvelopeIcon) : flow === "telegram" ? TelegramIcon : EnvelopeIcon;

  const title =
    step === "code" ? t("signIn.codeTitle") : step === "email" ? t("signIn.emailTitle") : t("signIn.phoneTitle");

  let text: ReactNode;
  if (step === "code") {
    const address = last?.address ?? "";
    const shown = last?.flow === "telegram" ? displayPhone(address) : address;
    const key = codeFlow === "telegram" ? "signIn.codeTextTelegram" : "signIn.codeTextEmail";
    const [before, after] = t(key, { address: ADDRESS_MARK }).split(ADDRESS_MARK);
    text = (
      <>
        {before}
        <span style={{ whiteSpace: "nowrap" }} className="whitespace-nowrap" data-testid="code-address">
          {shown}
        </span>
        {after}
      </>
    );
  } else {
    text = step === "email" ? t("signIn.emailText") : t("signIn.phoneText");
  }

  const back =
    step === "code" ? (
      <button
        type="button"
        onClick={backToAddress}
        aria-label={t("signIn.back")}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-sunken"
      >
        <ChevronIcon />
      </button>
    ) : (
      <Link
        href={`/${lang}`}
        aria-label={t("signIn.back")}
        className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-sunken"
      >
        <ChevronIcon />
      </Link>
    );

  const errorId = "sign-in-error";
  const waitId = "sign-in-wait";
  const cardId = "sign-in-card";

  const describedBy = (parts: (string | false)[]) => parts.filter(Boolean).join(" ") || undefined;

  return (
    <PageShell lang={lang} leading={back}>
      <form
        noValidate
        className="flex flex-1 flex-col pt-6"
        onSubmit={(event) => {
          event.preventDefault();
          if (step === "code") void verify();
          else void submitAddress();
        }}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sun-tint">
          <Icon />
        </div>
        <h1 className="mt-6 text-[28px] leading-[1.15] font-extrabold tracking-[-0.02em]">{title}</h1>
        <p className="mt-3 text-base leading-normal text-ink-muted">{text}</p>

        {step === "code" ? (
          <div className="mt-6">
            <label htmlFor="sign-in-code" className="block text-[13px] font-bold">
              {t("signIn.codeLabel")}
            </label>
            <div className="relative mt-2">
              <div aria-hidden="true" className="grid grid-cols-4 gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`flex h-16 items-center justify-center rounded-xl border-2 text-[28px] font-extrabold ${
                      wrong
                        ? "border-danger"
                        : codeFocused && !lock && i === Math.min(code.length, 3)
                          ? "border-ink"
                          : "border-field-border"
                    }`}
                  >
                    {code[i] ?? ""}
                  </div>
                ))}
              </div>
              <input
                ref={codeRef}
                id="sign-in-code"
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                disabled={lock !== null}
                readOnly={busy === "verify"}
                aria-invalid={wrong || undefined}
                aria-describedby={describedBy([!!shownCodeError && errorId, resent && "sign-in-resent"])}
                onFocus={() => setCodeFocused(true)}
                onBlur={() => setCodeFocused(false)}
                onClick={(event) => {
                  // AC-01-39: tapping the boxes changes nothing while the wrong-code error is shown.
                  if (wrong) event.currentTarget.select();
                }}
                onChange={(event) => {
                  setCode(onlyCodeDigits(event.target.value));
                  setCodeError(null);
                  setResent(false);
                }}
                className="absolute inset-0 h-full w-full opacity-0"
              />
            </div>
            {shownCodeError && (
              <p id={errorId} role="alert" className="mt-2 text-[13px] font-semibold text-danger">
                {shownCodeError.kind === "wrong"
                  ? t("signIn.wrongCode", { count: shownCodeError.left })
                  : errorText(shownCodeError.code)}
              </p>
            )}
            <p id="sign-in-resent" role="status" className="text-[13px] text-ink-muted">
              {resent ? t("signIn.resent") : ""}
            </p>
            {last && !resendReady && (
              <p className="mt-3 text-[13px] text-ink-muted">
                {t("signIn.wait", { time: countdown(last.waitUntil) })}
              </p>
            )}
            {resendReady && (
              <button
                type="button"
                onClick={() => void resend()}
                disabled={busy === "resend"}
                className="mt-3 flex min-h-11 items-center text-sm font-semibold underline underline-offset-4"
              >
                {t("signIn.resend")}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-6">
            {step === "phone" ? (
              <>
                <label htmlFor="sign-in-phone" className="block text-[13px] font-bold">
                  {t("signIn.phoneLabel")}
                </label>
                <input
                  ref={phoneRef}
                  id="sign-in-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  aria-invalid={!!fieldError || undefined}
                  aria-describedby={describedBy([!!fieldError && errorId, retryActive && waitId, noTelegram && cardId])}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    clearFieldMessages();
                  }}
                  className={`${inputClass} mt-2`}
                />
              </>
            ) : (
              <>
                <label htmlFor="sign-in-email" className="block text-[13px] font-bold">
                  {t("signIn.emailLabel")}
                </label>
                <input
                  ref={emailRef}
                  id="sign-in-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder={t("signIn.emailPlaceholder")}
                  value={email}
                  aria-invalid={!!fieldError || undefined}
                  aria-describedby={describedBy([!!fieldError && errorId, retryActive && waitId])}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearFieldMessages();
                  }}
                  className={`${inputClass} mt-2`}
                />
              </>
            )}
            {fieldError && (
              <p id={errorId} role="alert" className="mt-2 text-[13px] font-semibold text-danger">
                {errorText(fieldError)}
              </p>
            )}
            {retryActive && retryUntil !== null && (
              <p id={waitId} className="mt-2 text-[13px] text-ink-muted">
                {t("signIn.wait", { time: countdown(retryUntil) })}
              </p>
            )}
            {noTelegram && step === "phone" && (
              <div id={cardId} role="alert" className="mt-4 rounded-2xl bg-sun-tint p-4">
                <p className="text-sm font-bold">{t("signIn.noTelegramTitle")}</p>
                <p className="mt-1 text-[13px]">{t("signIn.noTelegramText")}</p>
                <button
                  type="button"
                  onClick={() => switchFlow("email")}
                  className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-surface-raised text-[13px] font-bold"
                >
                  <EnvelopeIcon size={16} />
                  {t("signIn.toEmailShort")}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="mt-auto pt-8">
          {step === "code" ? (
            <button
              type="submit"
              className={primaryButton}
              disabled={code.length !== 4 || lock !== null || busy === "verify"}
            >
              {busy === "verify" ? t("signIn.checking") : t("signIn.continue")}
            </button>
          ) : (
            <button type="submit" className={primaryButton} disabled={sending || retryActive}>
              {sending ? t("signIn.sending") : t("signIn.send")}
            </button>
          )}
          {step === "code" ? (
            <button type="button" onClick={backToAddress} className={linkButton}>
              {codeFlow === "telegram" ? t("signIn.changePhone") : t("signIn.changeEmail")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchFlow(step === "phone" ? "email" : "phone")}
              className={linkButton}
            >
              {step === "phone" ? t("signIn.toEmail") : t("signIn.toPhone")}
            </button>
          )}
        </div>
      </form>
    </PageShell>
  );
}

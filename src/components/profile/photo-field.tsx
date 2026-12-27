"use client";

import Image from "next/image";
import { useState } from "react";
import type { Locale } from "@/i18n/config";
import { getTranslator } from "@/i18n/messages";
import { navigate } from "@/lib/navigate";
import { sendPhoto, type ProfileAnswer } from "@/lib/profile/api";
import { preparePhoto } from "@/lib/profile/prepare-photo";
import { ErrorText } from "./error-text";
import { CameraIcon } from "./icons";
import { described, errorId, fieldId } from "./use-step-form";

type PhotoError = "UNSUPPORTED_FORMAT" | "IMAGE_TOO_SMALL" | "FILE_TOO_LARGE" | "SERVICE_UNAVAILABLE";

function errorOf(answer: ProfileAnswer | null): PhotoError {
  // Vercel refuses large requests with its own body, so every 413 counts.
  if (answer?.status === 413) return "FILE_TOO_LARGE";
  if (answer?.status === 400 && answer.code === "IMAGE_TOO_SMALL") return "IMAGE_TOO_SMALL";
  if (answer?.status === 415 && answer.code === "UNSUPPORTED_FORMAT") return "UNSUPPORTED_FORMAT";
  return "SERVICE_UNAVAILABLE";
}

/** The photo of step 1. A chosen photo is prepared and sent at once (section 5.3). */
export function PhotoField({
  lang,
  url,
  missing,
  sending,
  onSending,
  onSaved,
}: {
  lang: Locale;
  /** The saved photo. */
  url: string | null;
  /** The error when the person continues without a photo. */
  missing: string | undefined;
  sending: boolean;
  onSending: (sending: boolean) => void;
  onSaved: (url: string) => void;
}) {
  const t = getTranslator(lang);
  const [error, setError] = useState<PhotoError | null>(null);
  const errorText = missing ?? (error ? t(`errors.${error}`) : undefined);

  async function upload(file: File) {
    onSending(true);
    setError(null);
    let photo: Blob;
    try {
      photo = await preparePhoto(file);
    } catch {
      setError("UNSUPPORTED_FORMAT");
      onSending(false);
      return;
    }
    const answer = await sendPhoto(lang, photo);
    if (answer?.status === 401 || answer?.status === 403) {
      navigate(`/${lang}/sign-up`);
      return;
    }
    if (answer?.status === 200 && answer.photoUrl) onSaved(answer.photoUrl);
    else setError(errorOf(answer));
    onSending(false);
  }

  return (
    <div>
      <label className="flex cursor-pointer items-center gap-4 rounded-2xl has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-ink">
        <input
          type="file"
          id={fieldId("photo")}
          accept="image/*"
          className="sr-only"
          disabled={sending}
          {...described(errorText, errorId("photo"))}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
            event.target.value = ""; // so that the same file can be chosen again
          }}
        />
        <span
          className={`relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-sun-soft ${
            url ? "" : "border-2 border-dashed border-field-border"
          }`}
        >
          {url ? (
            <Image src={url} alt={t("profile.photoAlt")} width={80} height={80} unoptimized className="h-full w-full object-cover" />
          ) : (
            !sending && <CameraIcon />
          )}
          {sending && (
            <span
              role="status"
              className="absolute inset-0 flex items-center justify-center bg-surface-raised/85 text-center text-[10px] font-bold"
            >
              {t("profile.photoSending")}
            </span>
          )}
        </span>
        <span className="min-w-0">
          <span className="block text-[15px] font-bold">{url ? t("profile.photoDone") : t("profile.photoAdd")}</span>
          <span className={`mt-1 block text-[13px] ${url ? "font-bold underline underline-offset-4" : "text-ink-muted"}`}>
            {url ? t("profile.photoChange") : t("profile.photoWhy")}
          </span>
        </span>
      </label>
      <ErrorText id={errorId("photo")} text={errorText} />
    </div>
  );
}

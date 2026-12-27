import { ApiError } from "./http";

export type Flow = "telegram" | "email";
export type Address = { flow: Flow; address: string };

const PHONE = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Control characters and lone surrogates: the database cannot store some of them (spec 02, section 4.1). */
const UNSAFE = /[\p{Cc}\p{Cs}]/u;

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new ApiError("VALIDATION_ERROR");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new ApiError("VALIDATION_ERROR");
  }
  return body as Record<string, unknown>;
}

const given = (v: unknown) => v !== undefined && v !== null;

/** Which flow the body asks for. Both or neither of phone and email is a validation error. */
export function pickFlow(body: Record<string, unknown>): Flow {
  const hasPhone = given(body.phone);
  const hasEmail = given(body.email);
  if (hasPhone === hasEmail) throw new ApiError("VALIDATION_ERROR");
  return hasPhone ? "telegram" : "email";
}

/** Checks the format and returns the address as it is stored (email trimmed, lower case). */
export function normalizeAddress(flow: Flow, body: Record<string, unknown>): Address {
  if (flow === "telegram") {
    const phone = body.phone;
    if (typeof phone !== "string" || !PHONE.test(phone)) throw new ApiError("INVALID_PHONE");
    return { flow, address: phone };
  }
  const raw = body.email;
  if (typeof raw !== "string") throw new ApiError("INVALID_EMAIL");
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || UNSAFE.test(email) || !EMAIL.test(email)) throw new ApiError("INVALID_EMAIL");
  return { flow, address: email };
}

export function isFourDigits(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}$/.test(value);
}

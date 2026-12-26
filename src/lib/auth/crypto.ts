import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const MIN_SECRET_LENGTH = 32;

export function hmac(secret: string, ...parts: string[]): string {
  return createHmac("sha256", secret).update(parts.join(":")).digest("hex");
}

/** 4 random digits, `0000` to `9999`, from a cryptographic source. */
export function generateCode(): string {
  return String(randomInt(0, 10000)).padStart(4, "0");
}

export function hashCode(secret: string, codeId: string, code: string): string {
  return hmac(secret, codeId, code);
}

export function hashIp(secret: string, ip: string): string {
  return hmac(secret, "ip", ip);
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 32 random bytes as base64url: 43 characters. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

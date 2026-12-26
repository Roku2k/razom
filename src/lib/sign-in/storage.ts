/** What the sign-in page keeps in `sessionStorage` (spec 01-sign-in-screens, section 5.3). */

export type Flow = "telegram" | "email";
export type LockError = "CODE_EXPIRED" | "TOO_MANY_ATTEMPTS" | "ACCOUNT_REMOVED";

export type LastCode = {
  flow: Flow;
  address: string;
  /** Milliseconds since 1970 when the code was sent. */
  sentAt: number;
  /** Milliseconds since 1970 when a new code may be asked for. */
  waitUntil: number;
};

export type Saved = {
  step: "phone" | "email" | "code";
  phone: string;
  email: string;
  last: LastCode | null;
  lock: LockError | null;
};

const KEY = "razom.signIn";
const LOCKS: readonly string[] = ["CODE_EXPIRED", "TOO_MANY_ATTEMPTS", "ACCOUNT_REMOVED"];

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Never throws: if `sessionStorage` cannot be used, everything else still works. */
export function loadSaved(): Saved | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Saved> | null;
    if (!v || typeof v.phone !== "string" || typeof v.email !== "string") return null;
    if (v.step !== "phone" && v.step !== "email" && v.step !== "code") return null;
    let last: LastCode | null = null;
    const l = v.last;
    if (
      l &&
      (l.flow === "telegram" || l.flow === "email") &&
      typeof l.address === "string" &&
      isNumber(l.sentAt) &&
      isNumber(l.waitUntil)
    ) {
      last = { flow: l.flow, address: l.address, sentAt: l.sentAt, waitUntil: l.waitUntil };
    }
    const lock = typeof v.lock === "string" && LOCKS.includes(v.lock) ? (v.lock as LockError) : null;
    return { step: v.step, phone: v.phone, email: v.email, last, lock: last ? lock : null };
  } catch {
    return null;
  }
}

export function save(value: Saved): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Not available: the page works without it.
  }
}

export function clearSaved(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Not available: the page works without it.
  }
}

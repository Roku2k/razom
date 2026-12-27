/** What step 1 keeps in `sessionStorage` until it is saved (spec 02-profile-screens, section 5.4). */
export type AboutValues = {
  firstName: string;
  /** As shown in the field, for example `14.05.1993`. */
  birthDate: string;
  gender: "female" | "male" | null;
  email: string;
};

const KEY = "razom.profileAbout";

/** The kept values of this account, or null. Values of another account are deleted. Never throws. */
export function loadKept(accountId: string): AboutValues | null {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as (Partial<AboutValues> & { accountId?: unknown }) | null;
    if (
      v?.accountId !== accountId ||
      typeof v.firstName !== "string" ||
      typeof v.birthDate !== "string" ||
      typeof v.email !== "string"
    ) {
      clearKept();
      return null;
    }
    const gender = v.gender === "female" || v.gender === "male" ? v.gender : null;
    return { firstName: v.firstName, birthDate: v.birthDate, gender, email: v.email };
  } catch {
    return null;
  }
}

export function keep(accountId: string, values: AboutValues): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ accountId, ...values }));
  } catch {
    // Not available: the page works without it.
  }
}

export function clearKept(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Not available: the page works without it.
  }
}

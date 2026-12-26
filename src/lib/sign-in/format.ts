/** Cleaning and checking what a person types (spec 01-sign-in-screens, section 5.1). */

const PHONE_FORMAT = /^\+[1-9]\d{7,14}$/;
const UA_PHONE = /^\+380\d{9}$/;
const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Removes whitespace, `-`, `(` and `)`, then applies the first fitting line of the table, once. */
export function cleanPhone(value: string): string {
  const v = value.replace(/[\s\-()]/g, "");
  if (v.startsWith("+380+")) return v.slice(4);
  if (/^\+380380\d{9}$/.test(v)) return `+${v.slice(4)}`;
  if (/^\+3800\d{9}$/.test(v)) return `+380${v.slice(5)}`;
  if (/^0\d{9}$/.test(v)) return `+38${v}`;
  if (/^380\d{9}$/.test(v)) return `+${v}`;
  if (v.startsWith("00")) return `+${v.slice(2)}`;
  return v;
}

export function isValidPhone(phone: string): boolean {
  if (!PHONE_FORMAT.test(phone)) return false;
  return phone.startsWith("+380") ? UA_PHONE.test(phone) : true;
}

/** Only whitespace around it goes, and it becomes lower case. */
export function cleanEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_FORMAT.test(email);
}

/** `+380501234567` becomes `+380 50 123 45 67`; every other value stays as it is. */
export function displayPhone(phone: string): string {
  const m = /^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+380 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : phone;
}

/** `0:45`, or `1:05:00` from one hour. */
export function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = String(s % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

/** The first 4 digits of a text. */
export function onlyCodeDigits(value: string): string {
  return value.replace(/\D/g, "").slice(0, 4);
}

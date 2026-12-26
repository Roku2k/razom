/** The one clock of the sign-in feature. Tests set it; SQL receives the time as a value. */
let override: (() => Date) | null = null;

export function now(): Date {
  return override ? override() : new Date();
}

/** For tests only. Pass null to go back to the real clock. */
export function setClock(fn: (() => Date) | null): void {
  override = fn;
}

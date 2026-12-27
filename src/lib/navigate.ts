/** A full page load. Used after signing in and out, so no old page is reused. Tests replace it. */
export function navigate(url: string): void {
  window.location.assign(url);
}

/** Loads the current page again. Used when the browser brings back an old copy. Tests replace it. */
export function reload(): void {
  window.location.reload();
}

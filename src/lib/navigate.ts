/** A full page load. Used after signing in and out, so no old page is reused. Tests replace it. */
export function navigate(url: string): void {
  window.location.assign(url);
}

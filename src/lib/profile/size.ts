const LONGER_SIDE = 1080;
const SHORTER_SIDE = 400;

/**
 * The size of a stored photo, for the browser and the server (spec 02, section 5): smaller by the
 * larger one of 1080 ÷ longer side and 400 ÷ shorter side, never larger.
 */
export function photoSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(
    1,
    Math.max(LONGER_SIDE / Math.max(width, height), SHORTER_SIDE / Math.min(width, height)),
  );
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

import sharp, { type Metadata } from "sharp";
import { ApiError } from "@/lib/auth/http";

export const MAX_BYTES = 4_194_304;
export const MAX_PIXELS = 50_000_000;
export const MIN_SIDE = 400;
export const MAX_SIDE = 1080;
const FORMATS = new Set(["jpeg", "png", "webp"]);

/**
 * Makes our own JPEG from an upload (spec 02, section 5). The type is read from the bytes.
 * Throws `FILE_TOO_LARGE`, `UNSUPPORTED_FORMAT` or `IMAGE_TOO_SMALL`.
 */
export async function makeProfileJpeg(input: Buffer): Promise<Buffer> {
  if (input.length > MAX_BYTES) throw new ApiError("FILE_TOO_LARGE");

  let meta: Metadata;
  try {
    meta = await sharp(input).metadata();
  } catch {
    throw new ApiError("UNSUPPORTED_FORMAT");
  }
  if (!meta.format || !FORMATS.has(meta.format) || !meta.width || !meta.height) {
    throw new ApiError("UNSUPPORTED_FORMAT");
  }
  // For an animation only the first frame counts.
  const height = meta.pages && meta.pages > 1 && meta.pageHeight ? meta.pageHeight : meta.height;
  if (meta.width * height > MAX_PIXELS) throw new ApiError("FILE_TOO_LARGE");

  let output: Buffer;
  try {
    output = await sharp(input, { limitInputPixels: MAX_PIXELS + 1 })
      .rotate()
      .flatten({ background: "#ffffff" })
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .toColourspace("srgb")
      .jpeg({ quality: 82 })
      .toBuffer();
  } catch {
    throw new ApiError("UNSUPPORTED_FORMAT"); // damaged file
  }

  // Size after turning it upright: the orientations 5 to 8 swap width and height.
  const swapped = (meta.orientation ?? 1) >= 5;
  const [w, h] = swapped ? [height, meta.width] : [meta.width, height];
  if (w < MIN_SIDE || h < MIN_SIDE) throw new ApiError("IMAGE_TOO_SMALL");
  return output;
}

export type AllowedRasterMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif";

export interface ValidatedRaster {
  mimeType: AllowedRasterMime;
  width: number;
  height: number;
  sizeBytes: number;
}

export class RasterValidationError extends Error {
  constructor(
    public readonly statusCode: 400 | 413 | 415,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = "RasterValidationError";
  }
}

const MAX_DIMENSION = 8192;
const MAX_PIXELS = 33_554_432; // 32 megapixels ceiling against decompression bombs

function parsePng(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null;
  }
  // IHDR must be the first chunk at offset 12..15
  if (buf.toString("ascii", 12, 16) !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function parseGif(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 10) return null;
  const sig = buf.toString("ascii", 0, 6);
  if (sig !== "GIF87a" && sig !== "GIF89a") return null;
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  return { width, height };
}

function parseJpeg(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    // Skip fill bytes
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset++;
    // Standalone markers without length
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;

    // SOF0, SOF1, SOF2, SOF3
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2 || marker === 0xc3) {
      if (offset + 7 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { width, height };
    }
    offset += segLen;
  }
  return null;
}

function parseWebp(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") {
    return null;
  }
  const chunk = buf.toString("ascii", 12, 16);
  if (chunk === "VP8 " && buf.length >= 30) {
    // Lossy VP8 bitstream frame tag
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunk === "VP8L" && buf.length >= 25) {
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  if (chunk === "VP8X" && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }
  return null;
}

export function sanitizeAssetFilename(raw: string): string {
  const base = raw.split(/[\\/]/).pop()?.trim() ?? "";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  if (!cleaned || cleaned.length > 96) {
    throw new RasterValidationError(400, "ASSET_INVALID_FILENAME", "Asset filename is invalid or too long");
  }
  if (/\.svgz?$/i.test(cleaned) || /\.html?$/i.test(cleaned) || /\.js$/i.test(cleaned)) {
    throw new RasterValidationError(
      415,
      "ASSET_UNSUPPORTED_FORMAT",
      "Only bounded raster image formats (PNG, JPEG, WebP, GIF) are permitted; SVG and script formats are forbidden"
    );
  }
  return cleaned;
}

export function validateRasterBuffer(
  buf: Buffer,
  declaredMime?: string
): ValidatedRaster {
  if (buf.length === 0) {
    throw new RasterValidationError(400, "ASSET_EMPTY", "Uploaded image cannot be empty");
  }

  // Reject XML/SVG/HTML payloads immediately even before sniffing
  const headText = buf.subarray(0, Math.min(buf.length, 256)).toString("utf8").trimStart().toLowerCase();
  if (
    headText.startsWith("<svg") ||
    headText.startsWith("<?xml") ||
    headText.startsWith("<!doctype") ||
    headText.startsWith("<html") ||
    headText.startsWith("<script")
  ) {
    throw new RasterValidationError(
      415,
      "ASSET_NON_RASTER_PAYLOAD",
      "Active or vector markup payloads (SVG/XML/HTML) are rejected; only raster PNG/JPEG/WebP/GIF images are permitted"
    );
  }

  let detected: { mimeType: AllowedRasterMime; width: number; height: number } | null = null;

  const png = parsePng(buf);
  if (png) detected = { mimeType: "image/png", ...png };
  if (!detected) {
    const jpeg = parseJpeg(buf);
    if (jpeg) detected = { mimeType: "image/jpeg", ...jpeg };
  }
  if (!detected) {
    const webp = parseWebp(buf);
    if (webp) detected = { mimeType: "image/webp", ...webp };
  }
  if (!detected) {
    const gif = parseGif(buf);
    if (gif) detected = { mimeType: "image/gif", ...gif };
  }

  if (!detected) {
    throw new RasterValidationError(
      415,
      "ASSET_INVALID_MAGIC_BYTES",
      "Uploaded file failed raster magic-byte and header validation (supported: PNG, JPEG, WebP, GIF)"
    );
  }

  if (declaredMime) {
    const norm = declaredMime.split(";")[0]?.trim().toLowerCase();
    if (norm && norm !== "application/octet-stream" && norm !== detected.mimeType) {
      throw new RasterValidationError(
        415,
        "ASSET_MIME_MISMATCH",
        `Declared MIME '${norm}' does not match detected raster format '${detected.mimeType}'`
      );
    }
  }

  if (
    detected.width < 1 ||
    detected.height < 1 ||
    detected.width > MAX_DIMENSION ||
    detected.height > MAX_DIMENSION ||
    detected.width * detected.height > MAX_PIXELS
  ) {
    throw new RasterValidationError(
      400,
      "ASSET_DIMENSIONS_OUT_OF_BOUNDS",
      `Raster dimensions ${detected.width}x${detected.height} exceed safety bounds (${MAX_DIMENSION}x${MAX_DIMENSION})`
    );
  }

  return {
    mimeType: detected.mimeType,
    width: detected.width,
    height: detected.height,
    sizeBytes: buf.length
  };
}

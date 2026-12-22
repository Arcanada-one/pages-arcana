import zlib from "node:zlib";

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crcBuf]);
}

let cachedOgPng: Buffer | null = null;

/**
 * Generates a deterministic, lightweight 1200x630 branded PNG fallback for Open Graph / Telegram previews
 * when a page has no uploaded raster assets (PA-22). Zero external dependencies.
 */
export function getDefaultOgImagePng(): Buffer {
  if (cachedOgPng) return cachedOgPng;
  const width = 1200;
  const height = 630;
  const stride = 1 + width * 3;
  const raw = Buffer.alloc(stride * height);

  // Dark slate canvas (#0b0f17) with subtle inner card (#141923), accent border (#263042),
  // and crisp sky-blue geometric emblem (#38bdf8)
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    raw[rowOff] = 0; // filter: None
    for (let x = 0; x < width; x++) {
      let r = 11, g = 15, b = 23; // #0b0f17
      const inCard = x >= 80 && x < 1120 && y >= 70 && y < 560;
      const onBorder =
        inCard && (x < 83 || x >= 1117 || y < 73 || y >= 557);
      const topAccent = x >= 80 && x < 1120 && y >= 70 && y < 78;
      // Centered geometric diamond/page mark
      const dx = Math.abs(x - 600);
      const dy = Math.abs(y - 315);
      const inOuterDiamond = dx + dy <= 110 && dx + dy >= 86;
      const inInnerDiamond = dx + dy <= 44;

      if (topAccent) {
        r = 56; g = 189; b = 248; // #38bdf8
      } else if (onBorder) {
        r = 38; g = 48; b = 66; // #263042
      } else if (inOuterDiamond) {
        r = 56; g = 189; b = 248; // #38bdf8
      } else if (inInnerDiamond) {
        r = 125; g = 211; b = 252; // #7dd3fc
      } else if (inCard) {
        r = 20; g = 25; b = 35; // #141923
      }
      const p = rowOff + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  cachedOgPng = Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
  return cachedOgPng;
}

/**
 * Extracts a clean plain-text description (<= 200 chars) for og:description / meta description
 * from sanitized page HTML (prefers .deck / .intro, falls back to first <p>, then title).
 */
export function extractMetaDescription(safeHtml: string, fallbackTitle: string): string {
  const strip = (s: string) =>
    s
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, "\"")
      .replace(/&#39;/gi, "\x27")
      .replace(/\s+/g, " ")
      .trim();

  const patterns = [
    /<p[^>]*class="[^"]*\bdeck\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    /<p[^>]*class="[^"]*\bintro\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    /<p[^>]*>([\s\S]*?)<\/p>/i
  ];
  for (const re of patterns) {
    const m = re.exec(safeHtml);
    if (m && m[1]) {
      const text = strip(m[1]);
      if (text.length >= 16) {
        return text.length > 200 ? `${text.slice(0, 197).trimEnd()}...` : text;
      }
    }
  }
  const plain = strip(fallbackTitle);
  return plain.length > 200 ? `${plain.slice(0, 197).trimEnd()}...` : plain;
}

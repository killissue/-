export const IMAGE_MAX_BYTES = 20 * 1024 * 1024;
export const IMAGE_MAX_EDGE = 4096;
export const AUDIO_MAX_BYTES = 25 * 1024 * 1024;

export type ImageMagic = {
  format: "png" | "jpeg" | "webp";
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
};

export type AudioMagic = {
  format: "wav" | "mp3" | "ogg" | "flac";
  mime: "audio/wav" | "audio/mpeg" | "audio/ogg" | "audio/flac";
};

function startsWithAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function looksLikeMarkupOrText(bytes: Uint8Array): boolean {
  const sample = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 256))).toString("utf8").trimStart().toLowerCase();
  if (!sample) return false;
  return sample.startsWith("<")
    || sample.startsWith("<!doctype")
    || sample.startsWith("<html")
    || sample.startsWith("<svg")
    || sample.startsWith("<?xml")
    || sample.startsWith("{")
    || sample.includes("<script");
}

function pngSize(bytes: Buffer): ImageMagic | undefined {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") return;
  return {
    format: "png",
    mime: "image/png",
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

function jpegSize(bytes: Buffer): ImageMagic | undefined {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1]!;
    const size = bytes.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return {
        format: "jpeg",
        mime: "image/jpeg",
        height: bytes.readUInt16BE(offset + 5),
        width: bytes.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + size;
  }
}

function webpSize(bytes: Buffer): ImageMagic | undefined {
  if (bytes.length < 30 || !startsWithAscii(bytes, 0, "RIFF") || !startsWithAscii(bytes, 8, "WEBP")) return;
  const chunk = bytes.subarray(12, 16).toString();
  if (chunk === "VP8X" && bytes.length >= 30) {
    return {
      format: "webp",
      mime: "image/webp",
      width: 1 + bytes.readUIntLE(24, 3),
      height: 1 + bytes.readUIntLE(27, 3),
    };
  }
  if (chunk === "VP8 " && bytes.length >= 30) {
    return {
      format: "webp",
      mime: "image/webp",
      width: bytes.readUInt16LE(26) & 0x3fff,
      height: bytes.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
    const bits = bytes[21]! | (bytes[22]! << 8) | (bytes[23]! << 16) | (bytes[24]! << 24);
    return {
      format: "webp",
      mime: "image/webp",
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    };
  }
}

export function detectImageMagic(bytes: Uint8Array): ImageMagic | undefined {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return pngSize(buf) ?? jpegSize(buf) ?? webpSize(buf);
}

export function detectAudioMagic(bytes: Uint8Array): AudioMagic | undefined {
  if (bytes.length >= 12 && startsWithAscii(bytes, 0, "RIFF") && startsWithAscii(bytes, 8, "WAVE")) {
    return { format: "wav", mime: "audio/wav" };
  }
  if (bytes.length >= 4 && startsWithAscii(bytes, 0, "fLaC")) {
    return { format: "flac", mime: "audio/flac" };
  }
  if (bytes.length >= 4 && startsWithAscii(bytes, 0, "OggS")) {
    return { format: "ogg", mime: "audio/ogg" };
  }
  if (bytes.length >= 3 && startsWithAscii(bytes, 0, "ID3")) {
    return { format: "mp3", mime: "audio/mpeg" };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) {
    return { format: "mp3", mime: "audio/mpeg" };
  }
}

export function assertSafeImageBytes(bytes: Uint8Array, maxBytes = IMAGE_MAX_BYTES): ImageMagic {
  if (bytes.byteLength <= 0) throw new Error("图片产物为空");
  if (bytes.byteLength > maxBytes) throw new Error(`图片产物超过大小上限（${maxBytes} 字节）`);
  if (looksLikeMarkupOrText(bytes)) throw new Error("拒绝非图片内容（SVG / HTML / 文本）");
  const probed = detectImageMagic(bytes);
  if (!probed) throw new Error("图片必须是 PNG、JPEG 或 WebP");
  if (probed.width < 1 || probed.height < 1) throw new Error("图片尺寸无效");
  if (probed.width > IMAGE_MAX_EDGE || probed.height > IMAGE_MAX_EDGE) {
    throw new Error(`图片边长不能超过 ${IMAGE_MAX_EDGE}px`);
  }
  return probed;
}

export function assertSafeAudioBytes(bytes: Uint8Array, maxBytes = AUDIO_MAX_BYTES): AudioMagic {
  if (bytes.byteLength <= 0) throw new Error("音频产物为空");
  if (bytes.byteLength > maxBytes) throw new Error(`音频产物超过大小上限（${maxBytes} 字节）`);
  if (looksLikeMarkupOrText(bytes)) throw new Error("拒绝非音频内容（HTML / 文本）");
  const probed = detectAudioMagic(bytes);
  if (!probed) throw new Error("音频必须是 WAV、MP3、OGG 或 FLAC");
  return probed;
}

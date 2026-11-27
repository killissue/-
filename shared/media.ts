// One format table for batch review, collections, and design previews.
// Browsers may still reject a specific codec inside a supported container.
const mediaFormats = {
  mp4:  { kind: "video", collection: "mp4", preview: true },
  webm: { kind: "video", collection: "webm", preview: true },
  ogv:  { kind: "video", collection: "ogv", preview: false },
  mov:  { kind: "video", collection: "mov", preview: false },
  m4v:  { kind: "video", collection: "m4v", preview: false },
  png:  { kind: "image", collection: "png", preview: true },
  jpg:  { kind: "image", collection: "jpg", preview: true },
  jpeg: { kind: "image", collection: "jpg", preview: true },
  webp: { kind: "image", collection: "webp", preview: true },
  avif: { kind: "image", collection: "avif", preview: false },
  gif:  { kind: "image", collection: "gif", preview: false },
  svg:  { kind: "image", collection: null, preview: false },
} as const;

export function mediaFormat(path: string) {
  const extension = /\.([a-z\d]+)$/i.exec(path)?.[1]?.toLowerCase();
  return extension && Object.hasOwn(mediaFormats, extension)
    ? mediaFormats[extension as keyof typeof mediaFormats]
    : undefined;
}

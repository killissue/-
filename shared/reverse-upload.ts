// Keep each HTTP body below the existing 16 MiB service limit.
export const referenceLimitMiB = 128;
export const referenceLimit = referenceLimitMiB * 1024 * 1024;
export const proxyThreshold = 12 * 1024 * 1024;
export const referenceChunk = 8 * 1024 * 1024;

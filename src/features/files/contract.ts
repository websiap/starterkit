// Shared by client and server: no React, Hono, or database imports.

/**
 * Selfies are shrunk in the browser and sent as a base64 data URL inside the normal JSON body, so the core rules
 * (JSON only, 512 KiB body limit) stay untouched. 250 KB of JPEG is about 334 KB of base64.
 */
export const SELFIE = { maxBytes: 250_000, maxSide: 640 } as const
export const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,'

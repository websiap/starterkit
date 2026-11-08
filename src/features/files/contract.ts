// Shared by client and server: no React, Hono, or database imports.

/**
 * Selfies are shrunk in the browser and sent as a base64 data URL inside the normal JSON body, so the core rules
 * (JSON only, 512 KiB body limit) stay untouched. 250 KB of JPEG is about 334 KB of base64.
 */
export const SELFIE = { maxBytes: 250_000, maxSide: 640 } as const
export const JPEG_DATA_URL_PREFIX = 'data:image/jpeg;base64,'

/** Work-report photos: a little larger than a selfie, since the subject is a workplace, not a face. */
export const REPORT = { maxBytes: 300_000, maxSide: 1024 } as const

/**
 * Leave attachments (a photo or scan of a doctor's note). Larger than a selfie so text stays legible. 330 KB of JPEG is
 * about 440 KB of base64, which still fits the core's 512 KiB JSON body limit together with the other fields. PDFs do not
 * fit that rule, so only images are accepted.
 */
export const ATTACHMENT = { maxBytes: 330_000, maxSide: 1600 } as const

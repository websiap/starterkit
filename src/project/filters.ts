// This project's changes to values the starter computes.
import type { FilterFns } from '@/server/filters'
import { THEME_SCRIPT_HASH } from '@/server/spa'

// The page that opens the vault may not be framed, and may run scripts and make requests only to its own origin (SPEC
// "Pages' protection"). Vite's dev server needs inline scripts and its own socket, so the rest is for the built app.
const POLICY = [
  "default-src 'self'",
  `script-src 'self' ${THEME_SCRIPT_HASH}`,
  "connect-src 'self'",
  "style-src 'self' 'unsafe-inline'", // the UI library sets styles from script
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
]
const NO_FRAMES = "frame-ancestors 'none'"

export const spaHeaders = (dev: boolean): Record<string, string> => ({
  'Content-Security-Policy': (dev ? [NO_FRAMES] : [...POLICY, NO_FRAMES]).join('; '),
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
})

export default {
  'spa.headers': headers => ({ ...headers, ...spaHeaders(import.meta.env.DEV) }),
} satisfies FilterFns

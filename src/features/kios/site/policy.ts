// The Content-Security-Policy of the storefront's pages (SPEC 20). `private` pages (the order page, whose address holds
// the order's secret, and Area Pembeli) reach the site itself only, so no tag could run there. The plugin's inline
// scripts are allowed by hash: their text never changes, and a nonce would be shared by everyone through the cache.
import type { Tracking } from '../tracking'
import { INLINE_SCRIPTS } from './inline'

let hashes: string | null = null
async function inlineHashes(): Promise<string> {
  if (hashes) return hashes
  const all = await Promise.all(INLINE_SCRIPTS.map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
  return (hashes = all.map((h) => `'sha256-${btoa(String.fromCharCode(...new Uint8Array(h)))}'`).join(' '))
}

/** `dev`: Vite's dev server needs inline scripts and its socket; everything else is as in the built app. */
export async function contentPolicy(kind: 'private' | 'public', tracking: Tracking | null, dev: boolean): Promise<string> {
  const open = kind === 'public', meta = open && !!tracking?.meta, google = open && !!tracking?.google
  const rule = (name: string, ...sources: (string | false)[]) => [name, ...sources.filter(Boolean)].join(' ')
  return [
    rule('default-src', "'self'"),
    rule('script-src', "'self'", dev ? "'unsafe-inline'" : open && await inlineHashes(), meta && 'https://connect.facebook.net', google && 'https://www.googletagmanager.com'),
    rule('connect-src', "'self'", dev && 'ws:', meta && 'https://connect.facebook.net https://www.facebook.com', google && 'https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com'),
    // Text blocks and descriptions may show an image from any address.
    rule('img-src', "'self'", 'data:', open && 'https:'),
    rule('style-src', "'self'", "'unsafe-inline'"),
    rule('font-src', "'self'", 'data:'),
    rule('frame-src', open ? 'https://www.youtube-nocookie.com https://www.tiktok.com' : "'none'"),
    rule('object-src', "'none'"), rule('base-uri', "'none'"), rule('form-action', "'self'"),
    // Framed only by the site itself: the editor's preview.
    rule('frame-ancestors', "'self'"),
  ].join('; ')
}

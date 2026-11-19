// The company logo's storage and the installed app's identity (SPEC "Phase 5"): R2 keys, a PNG size check, and the
// web app manifest built from the public settings. Pure apart from types: the routes use it.
import type { PublicSettings } from '@/features/settings/contract'
import type { LogoName } from './contract'

export const logoKey = (name: LogoName) => `company/logo-${name}.png`

/** Width and height from a PNG's IHDR chunk, or null when the bytes are not a PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length < 24 || signature.some((byte, index) => bytes[index] !== byte)) return null
  if (String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

const DEFAULT_NAME = 'Ruang Tim'

/** The app's name, short name, and icon URLs (the uploaded logo, else the default icons in public/icons). */
export function appIdentity(settings: PublicSettings) {
  const name = (typeof settings['site.title'] === 'string' && settings['site.title'].trim()) || DEFAULT_NAME
  const short = typeof settings['ruangtim.appShortName'] === 'string' ? settings['ruangtim.appShortName'].trim() : ''
  const version = typeof settings['ruangtim.logo'] === 'number' ? settings['ruangtim.logo'] : 0
  const logo = (file: LogoName) => `/logo/${file}.png?v=${version}`
  return {
    name, shortName: short || name, logo: version > 0,
    icons: version > 0
      ? { any192: logo('icon-192'), any512: logo('icon-512'), maskable: logo('maskable-512'), apple: logo('apple-180') }
      : { any192: '/icons/icon-192.png', any512: '/icons/icon-512.png', maskable: '/icons/maskable-512.png', apple: '/icons/apple-touch-icon.png' },
  }
}

export function manifestOf(settings: PublicSettings) {
  const app = appIdentity(settings)
  return {
    name: app.name,
    short_name: app.shortName,
    description: 'Kantor virtual: ruang tim, tugas, chat, jadwal, dan laporan.',
    lang: 'id',
    id: '/app',
    start_url: '/app',
    scope: '/',
    display: 'standalone',
    background_color: '#fafbf9',
    theme_color: '#ffffff',
    icons: [
      { src: app.icons.any192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: app.icons.any512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: app.icons.maskable, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}

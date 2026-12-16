// The creator's profile as /admin/tampilan sends it (SPEC 6): name, about, avatar, banner, social links, theme.
// Browser-safe: the editor and the Worker's route both read it with these rules.
import { MEDIA_KEY, MESSAGES } from './contract'
import { parseTheme, type Theme } from './theme'

/** The social networks the profile links to, in the order they show. */
export const SOCIAL_KINDS = {
  instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', whatsapp: 'WhatsApp', facebook: 'Facebook', x: 'X', website: 'Situs web', email: 'Email',
} as const
export type SocialKind = keyof typeof SOCIAL_KINDS
export type SocialLink = { kind: SocialKind; url: string }

export type ProfileInput = { name: string; about: string; avatarKey: string; bannerKey: string; social: SocialLink[]; theme: Theme }

export const PROFILE_LIMITS = { name: 80, about: 300 }
export const PROFILE_MESSAGES = {
  name: 'Nama maksimal 80 karakter.',
  about: 'Tentang maksimal 300 karakter.',
  email: 'Alamat email tidak valid.',
  social: 'Link sosial tidak dikenal.',
  image: 'Gambar tidak valid. Unggah ulang.',
} as const

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i
const HTTP = /^https?:\/\/[^\s/?#@]+\.[^\s/?#@]+(?:[/?#]\S*)?$/i

/** Where a social link goes: `mailto:` for an email, the address itself otherwise. */
export const socialHref = (link: SocialLink) => (link.kind === 'email' ? `mailto:${link.url}` : link.url)

export function parseProfile(raw: unknown): { ok: true; value: ProfileInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const fail = (error: string) => ({ ok: false, error }) as const
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const name = text(r.name), about = text(r.about).replace(/\r\n?/g, '\n')
  if (name.length > PROFILE_LIMITS.name) return fail(PROFILE_MESSAGES.name)
  if (about.length > PROFILE_LIMITS.about) return fail(PROFILE_MESSAGES.about)
  const avatarKey = text(r.avatarKey), bannerKey = text(r.bannerKey)
  if ((avatarKey && !MEDIA_KEY.test(avatarKey)) || (bannerKey && !MEDIA_KEY.test(bannerKey))) return fail(PROFILE_MESSAGES.image)
  // Social links come as { [kind]: url }; empty ones are left out, and they are kept in SOCIAL_KINDS order.
  const given = (r.social && typeof r.social === 'object' && !Array.isArray(r.social) ? r.social : {}) as Record<string, unknown>
  const social: SocialLink[] = []
  for (const [kind, value] of Object.entries(given)) {
    if (!Object.hasOwn(SOCIAL_KINDS, kind)) return fail(PROFILE_MESSAGES.social)
    const url = text(value)
    if (!url) continue
    if (kind === 'email' ? !EMAIL.test(url) || url.length > 200 : !HTTP.test(url) || url.length > 2000) return fail(kind === 'email' ? PROFILE_MESSAGES.email : MESSAGES.url)
    social.push({ kind: kind as SocialKind, url })
  }
  const order = Object.keys(SOCIAL_KINDS)
  social.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
  const theme = parseTheme(r.theme)
  if (!theme.ok) return theme
  return { ok: true, value: { name, about, avatarKey, bannerKey, social, theme: theme.value } }
}

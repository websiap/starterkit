// The brand's <head> tags, for every page the starter renders (src/renderer.tsx) and for a project's own documents.
// Nothing without an icon: the project's public/favicon.ico stays the favicon, and the site is not installable.
import type { PublicSettings } from '@/features/settings/contract'
import { THEME_COLORS, brandOf } from './brand'

export function BrandHead({ settings }: { settings: PublicSettings | undefined }) {
  const { icon, shortName } = brandOf(settings)
  if (!icon) return null
  return <>
    <link rel="icon" type="image/png" sizes="32x32" href={icon.favicon} />
    <link rel="apple-touch-icon" href={icon.apple} />
    <link rel="manifest" href="/manifest.webmanifest" />
    <meta name="theme-color" media="(prefers-color-scheme: light)" content={THEME_COLORS.light} />
    <meta name="theme-color" media="(prefers-color-scheme: dark)" content={THEME_COLORS.dark} />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content={shortName} />
  </>
}

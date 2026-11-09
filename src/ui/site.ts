import type { PublicSettings } from '@/features/settings/contract'
import { siteTitle } from '@/features/site/title'

/** Public settings that the server embedded in the page shell (`spa()` in src/index.tsx). */
function embedded(): PublicSettings {
  try { return JSON.parse(document.getElementById('public-settings')?.textContent ?? '{}') } catch { return {} }
}

export const publicSettings = embedded()
export const SITE_TITLE = siteTitle(publicSettings)

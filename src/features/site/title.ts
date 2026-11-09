import { APP_NAME } from '@/app.config'
import type { PublicSettings } from '@/features/settings/contract'

/** The display name of the site: the setting `site.title`, or `APP_NAME` before anything is saved. */
export const siteTitle = (settings: PublicSettings | undefined) => settings?.['site.title'] ?? APP_NAME

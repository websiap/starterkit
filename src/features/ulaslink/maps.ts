import type { PublicSettings } from '@/features/settings/contract'

/** The Google Maps key: the admin's setting, else the Worker's variable, else null (the search is off). */
export const mapsApiKey = (settings: PublicSettings | undefined, env: Cloudflare.Env): string | null =>
  settings?.['ulaslink.googleMapsApiKey']?.trim() || env.GOOGLE_MAPS_API_KEY || null

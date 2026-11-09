import { useQuery } from '@tanstack/react-query'
import { settingsFromListing, type Settings } from '@/features/attendance/contract'
import type { SettingsMap } from '@/features/settings/contract'

/** The attendance settings for admin screens that format times (`undefined` while loading). Shares the cache with /admin/settings. */
export function useSettings(): Settings | undefined {
  const { data } = useQuery<{ settings: SettingsMap }>({ queryKey: ['/api/admin/settings'] })
  return data && settingsFromListing(data.settings)
}

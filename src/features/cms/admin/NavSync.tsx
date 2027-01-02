/** @jsxImportSource react */
// In the admin top bar, drawing nothing: keeps the sidebar in step with the content types and the "Mode lanjutan"
// setting. Their queries are the ones the pages use, so a change made there shows up here.
import { useEffect } from 'react'
import { useRevalidator } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { ContentTypeSummary } from '@/features/cms/content-types/contract'
import type { SettingsMap } from '@/features/settings/contract'
import { showInSidebar } from './sidebar'

const useSettings = () => useQuery<{ settings: SettingsMap }>({ queryKey: ['/api/admin/settings'] }).data?.settings

/** Whether the technical screens and words show. */
export function useAdvanced(): boolean {
  const state = useSettings()?.['cms.advanced']
  return !!state && 'value' in state && state.value === true
}

/** The site's time zone (Pengaturan), for times shown to the owner. */
export function useTimeZone(): string | undefined {
  const state = useSettings()?.['cms.timeZone']
  return state && 'value' in state && typeof state.value === 'string' ? state.value : undefined
}

/** The site's name (Tampilan or Pengaturan). */
export function useSiteName(): string {
  const state = useSettings()?.['site.title']
  return state && 'value' in state && typeof state.value === 'string' ? state.value : ''
}

export default function NavSync() {
  const { revalidate } = useRevalidator()
  const { data: types } = useQuery<ContentTypeSummary[]>({ queryKey: ['/api/admin/types'] })
  const settings = useSettings()
  useEffect(() => { if (showInSidebar(types, settings)) void revalidate() }, [types, settings])
  return null
}

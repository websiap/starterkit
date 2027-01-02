// What the sidebar shows that the database decides: the content types and the advanced mode. Browser code.
// `client.ts` reads it on every render; `NavSync` fills it and asks the shell to render again.
import type { ContentTypeSummary } from '@/features/cms/content-types/contract'
import type { SettingsMap } from '@/features/settings/contract'

type Type = { id: string; label: string }
/** Shown until the server has answered: the types of a new installation (builtin.ts). */
const BUILTIN: Type[] = [{ id: 'artikel', label: 'Artikel' }, { id: 'halaman', label: 'Halaman' }, { id: 'kategori', label: 'Kategori' }]

export const sidebar = {
  advanced: false,
  types: BUILTIN,
  reset() { this.advanced = false; this.types = BUILTIN },
}

/** Takes the server's answers, each one when it has arrived. True when the sidebar has to change. */
export function showInSidebar(types: ContentTypeSummary[] | undefined, settings: SettingsMap | undefined): boolean {
  const shown = () => JSON.stringify([sidebar.advanced, sidebar.types])
  const before = shown()
  if (types) sidebar.types = types.map(({ id, label }) => ({ id, label }))
  const advanced = settings?.['cms.advanced']
  if (advanced && 'value' in advanced) sidebar.advanced = advanced.value === true
  return shown() !== before
}

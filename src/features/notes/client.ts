import { FileText, Plus } from 'lucide-react'
import type { NoteSummary } from '@/features/notes/contract'
import type { ListPage } from '@/features/list/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import { t } from '@/locale'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/notes', label: t('Catatan'), icon: FileText, order: 20 },
  ],
  // The command palette (Ctrl/⌘+K): a command, and notes found by title as the user types.
  commands: [
    { id: 'notes.new', area: 'app', label: t('Catatan baru'), keywords: [t('tulis'), t('buat')], icon: Plus, href: '/app/notes/new' },
  ],
  search: async (query, area) => {
    if (area !== 'app') return []
    const page = await request<ListPage<NoteSummary>>(`/api/notes?${new URLSearchParams({ q: query, size: '5' })}`)
    return page.items.map((note) => ({ id: String(note.id), label: note.title, description: note.status === 'draft' ? t('Draf') : t('Terbit'), group: t('Catatan'), href: `/app/notes/${note.id}/edit`, icon: FileText }))
  },
})

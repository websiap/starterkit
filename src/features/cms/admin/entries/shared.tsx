/** @jsxImportSource react */
// Pieces shared by the entry list and editor.
import type { EntryStatus } from '@/features/cms/entries/contract'
import { RequestError } from '@/ui/shared'
import { Badge } from '@/ui/components/badge'

const LABEL: Record<EntryStatus, string> = { draft: 'Draf', published: 'Terbit', changed: 'Ada perubahan' }

export function StatusBadge({ status }: { status: EntryStatus }) {
  return <Badge variant={status === 'published' ? 'default' : status === 'changed' ? 'outline' : 'secondary'}>{LABEL[status]}</Badge>
}

/** A stored instant as date and time, in the site's time zone (the reader's own until the setting has loaded). */
export const when = (instant: string, timeZone?: string) =>
  new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', timeZone }).format(new Date(instant))

/** Why a delete failed: the server's message names what blocks it. */
export const deleteMessage = (error: unknown) => error instanceof RequestError ? error.message : 'Gagal menghapus.'

/** An entry's editor sits under its type, so the sidebar and breadcrumb show the type's entry. */
export const entryPath = (entry: { type: string; id: number }) => `/admin/types/${entry.type}/entries/${entry.id}`

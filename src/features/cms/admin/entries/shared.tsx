/** @jsxImportSource react */
// Pieces shared by the entry list and editor.
import type { EntryStatus } from '@/features/cms/entries/contract'
import { RequestError } from '@/ui/shared'
import { Badge } from '@/ui/components/badge'

const LABEL: Record<EntryStatus, string> = { draft: 'Draf', published: 'Terbit', changed: 'Ada perubahan' }

export function StatusBadge({ status }: { status: EntryStatus }) {
  return <Badge variant={status === 'published' ? 'default' : status === 'changed' ? 'outline' : 'secondary'}>{LABEL[status]}</Badge>
}

type Blocked = { blocked?: { children: number[]; references: { entry: number; type: string; field: string }[] } }

const MOMENT = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' })
/** A stored instant as date and time, in the reader's own time zone. */
export const when = (instant: string) => MOMENT.format(new Date(instant))

/** Why a delete failed, with the entries that block it. */
export function deleteMessage(error: unknown): string {
  if (!(error instanceof RequestError)) return 'Gagal menghapus.'
  const blocked = (error.data as Blocked).blocked
  if (!blocked) return error.message
  if (blocked.children.length) return `${error.message} Subhalaman: #${blocked.children.join(', #')}.`
  return `${error.message} Ditautkan dari: ${blocked.references.map(ref => `#${ref.entry} (${ref.type}.${ref.field})`).join(', ')}.`
}

/** An entry's editor sits under its type, so the sidebar and breadcrumb show the type's entry. */
export const entryPath = (entry: { type: string; id: number }) => `/admin/types/${entry.type}/entries/${entry.id}`

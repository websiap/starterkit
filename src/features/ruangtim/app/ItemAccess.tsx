/** @jsxImportSource react */
// "Akses" of one card, post, event, check-in, or doc (SPEC "Item overrides"): each member of the room who sees it, their
// role in the room, and a role for this item only. Who may see the item does not change here.
import { useQuery } from '@tanstack/react-query'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { ROLE_LABELS, type OverrideRole } from '../access'
import type { AccessItem, ItemAccess } from '../contract-access'
import { PersonAvatar, RoleBadge } from './people'
import { act } from './tasks'

const NOUNS: Record<AccessItem, string> = { card: 'tugas', post: 'pengumuman', event: 'jadwal', checkin: 'pertanyaan rutin', doc: 'dokumen' }
const FOLLOW = 'room'

export const accessKey = (type: AccessItem, id: number) => `/api/ruangtim/access/${type}/${id}`

export function ItemAccessDialog({ type, id, open, onOpenChange }: { type: AccessItem; id: number; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { data, error } = useQuery<ItemAccess>({ queryKey: [accessKey(type, id)], enabled: open })
  const change = async (userId: number, value: string) => {
    const role = value === FOLLOW ? null : value as OverrideRole
    await act(accessKey(type, id), 'PUT', { userId, role }, 'Akses diubah.')
  }
  const manages = data?.people.some(person => person.choices.length > 0)
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Akses {NOUNS[type]}{data ? `: ${data.name}` : ''}</DialogTitle>
        <DialogDescription>
          Peran khusus untuk {NOUNS[type]} ini saja, misalnya agar seorang Anggota bisa mengubahnya. Siapa yang bisa melihatnya tidak berubah.
          {data && !manages && ' Hanya Kontributor ke atas yang bisa mengubah akses.'}
        </DialogDescription>
      </DialogHeader>
      {error ? <p className="text-sm text-destructive">{error.message}</p>
        : !data ? <div className="h-32 animate-pulse rounded-lg bg-muted/40" />
        : <ul className="max-h-[60vh] divide-y overflow-y-auto rounded-lg border">{data.people.map(person => <li key={person.id} className="flex items-center gap-3 px-3 py-2">
          <PersonAvatar id={person.id} name={person.fullName} className="size-8" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{person.fullName}</p>
            <p className="text-xs text-muted-foreground">Di {data.roomName}: {ROLE_LABELS[person.roomRole]}</p>
          </div>
          {person.choices.length > 1
            ? <Select value={person.override ?? FOLLOW} onValueChange={value => void change(person.id, value)}>
              <SelectTrigger className="h-8 w-44" aria-label={`Akses ${person.fullName}`}><SelectValue /></SelectTrigger>
              <SelectContent>{person.choices.map(choice => <SelectItem key={choice ?? FOLLOW} value={choice ?? FOLLOW}>
                {choice === null ? 'Ikuti peran ruang' : ROLE_LABELS[choice]}</SelectItem>)}</SelectContent>
            </Select>
            : <span className="flex items-center gap-1.5">{person.override && <span className="text-xs text-muted-foreground">khusus</span>}<RoleBadge role={person.role} /></span>}
        </li>)}</ul>}
    </DialogContent>
  </Dialog>
}

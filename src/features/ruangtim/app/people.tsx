/** @jsxImportSource react */
import { Avatar, AvatarFallback } from '@/ui/components/avatar'
import { Badge } from '@/ui/components/badge'
import { cn } from '@/ui/utils'
import { ROLE_LABELS, type CompanyRole } from '../access'

export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]!.toUpperCase()).join('') || '?'

// Eight calm background tints; a person keeps theirs (by id), so faces are recognisable in lists.
const TINTS = ['bg-emerald-100 text-emerald-900', 'bg-sky-100 text-sky-900', 'bg-amber-100 text-amber-900', 'bg-rose-100 text-rose-900',
  'bg-violet-100 text-violet-900', 'bg-teal-100 text-teal-900', 'bg-orange-100 text-orange-900', 'bg-indigo-100 text-indigo-900']

export function PersonAvatar({ id, name, className }: { id: number; name: string; className?: string }) {
  return <Avatar className={cn('size-8', className)}>
    <AvatarFallback className={cn('text-xs font-semibold', TINTS[id % TINTS.length])} title={name}>{initialsOf(name)}</AvatarFallback>
  </Avatar>
}

export function RoleBadge({ role }: { role: CompanyRole }) {
  const variant = role === 'owner' || role === 'admin' ? 'default' : role === 'manager' ? 'secondary' : 'outline'
  return <Badge variant={variant}>{ROLE_LABELS[role]}</Badge>
}

/** One sentence per role, for pickers. */
export const ROLE_HINTS: Record<CompanyRole, string> = {
  owner: 'Semua akses, termasuk zona bahaya perusahaan.',
  admin: 'Semua akses kecuali zona bahaya. Melihat semua ruang.',
  manager: 'Membuat ruang, mengundang orang, mengelola ruang miliknya.',
  contributor: 'Mengelola ruang miliknya, tidak bisa mengundang orang.',
  member: 'Bekerja di ruang miliknya: tugas, komentar, chat.',
}

/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import type { DirectoryPayload, PrincipalRef, RoleSlot } from '@/features/alurkerja/contract'
import { Label } from '@/ui/components/label'

const encode = (ref: PrincipalRef | null | undefined) => (ref ? `${ref.type}:${ref.id}` : '')

function decode(raw: string): PrincipalRef | null {
  const m = /^(user|group):(\d+)$/.exec(raw)
  return m ? { type: m[1] as 'user' | 'group', id: Number(m[2]) } : null
}

export const defaultRoleMap = (slots: RoleSlot[]): Record<string, PrincipalRef> =>
  Object.fromEntries(slots.flatMap((slot) => (slot.defaultAssignee ? [[slot.key, slot.defaultAssignee]] : [])))

/** Who fills each role slot of a workflow. Shows nothing for a workflow without role slots. */
export function RoleSelects({ slots, value, onChange }: { slots: RoleSlot[]; value: Record<string, PrincipalRef>; onChange: (next: Record<string, PrincipalRef>) => void }) {
  const { data: directory } = useQuery<DirectoryPayload>({ queryKey: ['/api/alurkerja/directory'] })
  if (!slots.length) return null
  return (
    <div className="space-y-3">
      <Label>Penugasan Peran (Role Assignment)</Label>
      {slots.map((slot) => (
        <div key={slot.key} className="space-y-1">
          <Label htmlFor={`slot-${slot.key}`} className="text-xs text-muted-foreground">{slot.label}</Label>
          <select
            id={`slot-${slot.key}`}
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={encode(value[slot.key])}
            onChange={(e) => {
              const next = { ...value }
              const picked = decode(e.target.value)
              if (picked) next[slot.key] = picked
              else delete next[slot.key]
              onChange(next)
            }}
          >
            <option value="">(Gunakan penanggung jawab default / pemulai)</option>
            {(directory?.groups ?? []).length > 0 && (
              <optgroup label="Grup">
                {directory!.groups.map((g) => (
                  <option key={g.id} value={`group:${g.id}`}>Grup: {g.name}</option>
                ))}
              </optgroup>
            )}
            {(directory?.users ?? []).length > 0 && (
              <optgroup label="Pengguna">
                {directory!.users.map((u) => (
                  <option key={u.id} value={`user:${u.id}`}>{u.displayName} (@{u.username})</option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      ))}
    </div>
  )
}

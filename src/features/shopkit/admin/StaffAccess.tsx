/** @jsxImportSource react */
// Hak Akses > one staff account (`/admin/staff/:id`): full access, or permissions per action.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Switch } from '@/ui/components/switch'
import { FormPage } from '@/ui/FormPage'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { PERMISSION_GROUPS, requiredBy, withViews, type Permission, type StaffMember } from '../permissions'

const SECTIONS = [...new Set(PERMISSION_GROUPS.map((g) => g.section))]
const API = '/api/admin/shopkit/staff'
const BACK = { to: '/admin/staff', label: 'Hak Akses' }

export default function StaffAccessPage() {
  const { id } = useParams()
  const { data, error } = useQuery<StaffMember[]>({ queryKey: [API], gcTime: 0, refetchOnWindowFocus: false })
  const member = data?.find((m) => String(m.id) === id)
  if (error || (data && (!member || member.self))) return <div className="space-y-6"><PageHeader title="Atur Akses" back={BACK} />
    <EmptyState title={member ? 'Ini akun Anda sendiri' : 'Staf tidak ditemukan'} description={error?.message ?? (member ? 'Minta staf lain dengan akses penuh untuk mengubahnya.' : 'Akun ini mungkin sudah dihapus atau bukan staf lagi.')} /></div>
  if (!member) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <Editor key={member.id} member={member} />
}

function Editor({ member }: { member: StaffMember }) {
  const [full, setFull] = useState(member.full)
  // Show prerequisites ticked (matching what saving writes via parseAccess), so an existing row missing one is never unticked and disabled.
  const [picked, setPicked] = useState<readonly Permission[]>(() => withViews(member.permissions))
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const dirty = full !== member.full || (!full && picked.join() !== member.permissions.join())
  // Ticking an action ticks the "lihat" it needs; that one stays ticked while an action needs it.
  const set = (keys: readonly Permission[], on: boolean) => setPicked(withViews(on ? [...picked, ...keys] : picked.filter((p) => !keys.includes(p))))

  async function save(leave: (go: () => void) => void) {
    setBusy(true)
    try {
      await request(`${API}/${member.id}`, 'PUT', { full, permissions: full ? [] : picked })
      toast.success(`Akses ${member.name} disimpan.`)
      leave(() => void navigate('/admin/staff'))
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan akses.') } finally { setBusy(false) }
  }

  return <FormPage title={`Akses ${member.name}`} back={BACK} dirty={dirty} busy={busy} actions={[{ id: 'save', label: 'Simpan', primary: true }]} onAction={(_action, leave) => void save(leave)}>
    <div className="max-w-5xl space-y-6">
      <label className="flex items-start gap-3 rounded-xl border bg-card p-4 text-sm">
        <Switch id="full" className="mt-0.5" checked={full} onCheckedChange={setFull} />
        <span><span className="block font-medium">Akses penuh</span>
          <span className="block text-muted-foreground">Semua menu, termasuk Staf, Hak Akses, Integrasi &amp; Sistem, Logo &amp; aplikasi, dan Backup. Matikan untuk memilih izin satu per satu.</span></span>
      </label>
      {!full && SECTIONS.map((section) => {
        const groups = PERMISSION_GROUPS.filter((g) => g.section === section)
        const gridClass = groups.length === 1 ? 'grid gap-4' : groups.length === 3 && section === 'Toko' ? 'grid items-start gap-4 md:grid-cols-3' : 'grid items-start gap-4 md:grid-cols-2'
        return <section key={section} className="space-y-3">
          <h2 className="text-xs font-medium text-muted-foreground">{section}</h2>
          <div className={gridClass}>{groups.map((group) => {
            const keys = group.items.map((i) => i.key)
            const all = keys.every((k) => picked.includes(k))
            const wide = group.label === 'Diskon' || group.label === 'Pelanggan'
            const itemsClass = group.label === 'Diskon' ? 'grid gap-2.5 sm:grid-cols-3' : group.label === 'Pelanggan' ? 'grid gap-2.5 sm:grid-cols-2' : 'space-y-2.5'
            return <fieldset key={group.label} className={cn('rounded-xl border bg-card p-4', group.label === 'Diskon' && 'md:col-span-2')}>
              <legend className="sr-only">{group.label}</legend>
              <div className="mb-3 flex items-center justify-between gap-2"><p className="font-medium">{group.label}</p>
                <Button type="button" size="sm" variant="ghost" className="h-7" onClick={() => set(keys, !all)}>{all ? 'Kosongkan' : 'Pilih semua'}</Button></div>
              <div className={wide ? itemsClass : 'space-y-2.5'}>{group.items.map((item) => {
                const neededBy = requiredBy(picked, item.key)
                const locked = neededBy.length > 0
                return <label key={item.key} className="flex items-start gap-2.5 text-sm">
                  <Checkbox className="mt-0.5" checked={picked.includes(item.key)} disabled={locked} onCheckedChange={(on) => set([item.key], on === true)} />
                  <span>{item.label}{'hint' in item && <span className="block text-xs text-muted-foreground">{item.hint}</span>}
                    {locked && <span className="block text-xs text-muted-foreground">Diperlukan oleh {neededBy.join(', ')}.</span>}</span>
                </label>
              })}</div>
            </fieldset>
          })}</div>
        </section>
      })}
    </div>
  </FormPage>
}

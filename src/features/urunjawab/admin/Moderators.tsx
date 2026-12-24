/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { Moderator } from '../contract'
import { problem } from '../app/parts'
import { CARD_LIST } from '../app/styles'

const URL = '/api/admin/urunjawab/moderators'
export default function Moderators() {
  const { data, error } = useQuery<{ items: Moderator[] }>({ queryKey: [URL] })
  const [chosen, setChosen] = useState<ComboboxOption | null>(null)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<Moderator | null>(null)
  const items = data?.items ?? []
  async function search(query: string): Promise<ComboboxOption[]> {
    const { items: users } = await request<ListPage<AuthUser>>(`/api/admin/users?${new URLSearchParams({ q: query, size: '20' })}`)
    // Admins may do everything already.
    return users.filter(user => user.role !== 'admin' && !items.some(item => item.user_id === user.id)).map(user => ({ value: String(user.id), label: user.display_name || user.username, description: user.email ?? user.username }))
  }
  async function add(event: FormEvent) {
    event.preventDefault()
    if (!chosen) { toast.error('Pilih anggota dulu.'); return }
    setBusy(true)
    try { await request(`${URL}/${chosen.value}`, 'PUT', {}); toast.success('Moderator ditambahkan.'); setChosen(null) } catch (failure) { problem(failure) }
    setBusy(false)
  }
  return <div className="space-y-6">
    <PageHeader title="Moderator" description="Moderator meninjau tulisan, menangani laporan, dan merapikan tag. Admin selalu punya hak yang sama." />
    {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
    <form className="flex max-w-3xl flex-wrap gap-2" onSubmit={add}><Combobox className="w-72 max-w-full" aria-label="Anggota" value={chosen} onChange={setChosen} search={search} placeholder="Pilih anggota" emptyText="Tidak ada anggota yang cocok." /><Button disabled={busy}>Jadikan moderator</Button></form>
    {data && (items.length ? <ul className={CARD_LIST}>{items.map(item => <li key={item.user_id} className="flex items-center gap-3 px-4 py-3 text-sm">
      <span className="min-w-0 flex-1"><a className="font-medium break-words hover:underline" href={`/u/${item.handle}`}>{item.name}</a><br /><span className="text-xs text-muted-foreground">@{item.handle}</span></span>
      <Button size="sm" variant="outline" onClick={() => setRemoving(item)}>Cabut</Button></li>)}</ul>
      : <EmptyState className="max-w-3xl" icon={ShieldCheck} title="Belum ada moderator" description="Admin meninjau semuanya sendiri." />)}
    {removing && <ConfirmDialog open onOpenChange={() => setRemoving(null)} title={`Cabut hak moderator ${removing.name}?`} description="Akunnya kembali menjadi anggota biasa." confirmLabel="Cabut" destructive
      onConfirm={async () => { await request(`${URL}/${removing.user_id}`, 'DELETE'); toast.success('Moderator dicabut.') }} />}
  </div>
}

/** @jsxImportSource react */
// "Keamanan" (INVENTORY 16.1–16.3, PLAN phase 8 item 5): the IP and WhatsApp allow/block lists an operator keeps by
// hand. An entry is one address or one number — stored as `62…` so `08…` and `+62…` are the same entry — with the rule
// it answers and the reason, so a refusal can say why. The limits and Turnstile live in the settings sections; this page
// lists what was decided by hand and lets the operator add or remove it.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Plus, ShieldBan, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'

type Kind = 'ip' | 'number'
type Rule = 'block' | 'allow'
type Entry = { id: number; kind: Kind; rule: Rule; value: string; note: string; createdAt: number }

const empty = { kind: 'number' as Kind, rule: 'block' as Rule, value: '', note: '' }
const when = (at: number) => new Date(at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

export default function Security() {
  const client = useQueryClient()
  const { data } = useQuery<{ entries: Entry[] }>({ queryKey: ['/api/admin/keamanan'] })
  const entries = data?.entries ?? []
  const [draft, setDraft] = useState<typeof empty | null>(null)
  const [deleting, setDeleting] = useState<Entry | null>(null)
  const [busy, setBusy] = useState(false)

  const save = async () => {
    if (!draft) return
    setBusy(true)
    try {
      const result = await request<{ entries: Entry[] }>('/api/admin/keamanan', 'POST', draft)
      client.setQueryData(['/api/admin/keamanan'], result)
      toast.success(draft.rule === 'allow' ? 'Alamat atau nomor diizinkan.' : 'Alamat atau nomor diblokir.')
      setDraft(null)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Permintaan gagal.') }
    finally { setBusy(false) }
  }

  const remove = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      const result = await request<{ entries: Entry[] }>(`/api/admin/keamanan/${deleting.id}`, 'DELETE')
      client.setQueryData(['/api/admin/keamanan'], result)
      toast.success('Entri dihapus.')
      setDeleting(null)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Permintaan gagal.') }
    finally { setBusy(false) }
  }

  const blocked = entries.filter(entry => entry.rule === 'block')
  const allowed = entries.filter(entry => entry.rule === 'allow')

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Keamanan</h1>
        <p className="text-sm text-muted-foreground">Daftar IP dan nomor WhatsApp yang ditolak atau diizinkan. Batas kiriman dan Turnstile diatur di Pengaturan.</p>
      </div>
      <Button onClick={() => setDraft({ ...empty })}><Plus />Tambah entri</Button>
    </div>

    <List title="Ditolak" icon={<ShieldBan />} entries={blocked} empty="Belum ada alamat atau nomor yang ditolak." onDelete={setDeleting}
      note="Donasi dari sini ditolak saat dikirim, dengan catatan sebagai alasannya." />
    <List title="Diizinkan" icon={<ShieldCheck />} entries={allowed} empty="Belum ada pengecualian." onDelete={setDeleting}
      note="Entri di sini selalu lolos, termasuk saat batas kiriman per IP terlampaui — untuk kantor atau warnet." />

    <p className="text-sm text-muted-foreground">
      Batas per IP dan per nomor, mode saat batas terlampaui, serta kunci Turnstile ada di <Link to="/admin/settings" className="underline underline-offset-2">Pengaturan → Keamanan &amp; anti-spam</Link>.
      Turnstile diperiksa di server, jadi token yang salah atau kedaluwarsa selalu ditolak.
    </p>

    {draft ? <FormSheet
      open
      title="Tambah entri"
      dirty={draft.value.trim() !== '' || draft.note.trim() !== ''}
      busy={busy}
      onOpenChange={open => { if (!open) setDraft(null) }}
      onSubmit={() => void save()}
    >
      <div className="space-y-2">
        <Label>Jenis</Label>
        <Select value={draft.kind} onValueChange={value => setDraft({ ...draft, kind: value as Kind })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="number">Nomor WhatsApp</SelectItem>
            <SelectItem value="ip">Alamat IP</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Aturan</Label>
        <Select value={draft.rule} onValueChange={value => setDraft({ ...draft, rule: value as Rule })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="block">Tolak</SelectItem>
            <SelectItem value="allow">Izinkan</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="access-value">{draft.kind === 'ip' ? 'Alamat IP' : 'Nomor WhatsApp'}</Label>
        <Input
          id="access-value"
          value={draft.value}
          onChange={event => setDraft({ ...draft, value: event.target.value })}
          placeholder={draft.kind === 'ip' ? '203.0.113.9' : '0812-3456-7890'}
          inputMode={draft.kind === 'ip' ? 'text' : 'tel'}
        />
        <p className="text-xs text-muted-foreground">{draft.kind === 'ip' ? 'Satu alamat, bukan rentang.' : 'Nomor 08… dan +62… dianggap sama.'}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="access-note">Catatan (opsional)</Label>
        <Input
          id="access-note"
          value={draft.note}
          onChange={event => setDraft({ ...draft, note: event.target.value })}
          placeholder="Alasan, tampil di pesan penolakan"
          maxLength={120}
        />
      </div>
    </FormSheet> : null}

    {deleting ? <ConfirmDialog
      open
      title="Hapus entri?"
      description={`${deleting.value} tidak lagi ${deleting.rule === 'allow' ? 'diizinkan' : 'ditolak'}.`}
      confirmLabel="Hapus"
      destructive
      onOpenChange={open => { if (!open) setDeleting(null) }}
      onConfirm={() => void remove()}
    /> : null}
  </div>
}

function List({ title, icon, entries, empty, note, onDelete }: {
  title: string; icon: React.ReactNode; entries: Entry[]; empty: string; note: string; onDelete: (entry: Entry) => void
}) {
  return <section className="rounded-xl border bg-background">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <h2 className="flex items-center gap-2 text-sm font-semibold">{icon}{title} ({entries.length})</h2>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
    {entries.length === 0
      ? <p className="px-4 py-6 text-sm text-muted-foreground">{empty}</p>
      : <ul>
        {entries.map(entry => <li key={entry.id} className="flex items-center justify-between gap-3 border-t px-4 py-3 first:border-t-0">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{entry.value}<span className="ml-2 text-xs font-normal text-muted-foreground">{entry.kind === 'ip' ? 'IP' : 'WhatsApp'}</span></p>
            <p className="truncate text-xs text-muted-foreground">{entry.note ? `${entry.note} · ` : ''}ditambahkan {when(entry.createdAt)}</p>
          </div>
          <Button variant="ghost" size="icon" aria-label={`Hapus ${entry.value}`} onClick={() => onDelete(entry)}><Trash2 /></Button>
        </li>)}
      </ul>}
  </section>
}

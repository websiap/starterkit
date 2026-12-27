/** @jsxImportSource react */
import { useState } from 'react'
import { Monitor, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { request } from '@/ui/shared'
import { MAX_TICKET_NOTE, TICKET_DATES, type TicketDateMode, type TicketDesign, type TicketDesignInput } from '../contract'
import { AccentPicker, ImageBox, Panel, Preview } from './DesignPage'
import { attempt, EventWorkspace, useEvent } from './EventWorkspace'
import { errorMessage, useCanManage } from './format'
import { uploadImage } from './image'
import { useUnsavedForm } from './Unsaved'

/** `/app/acara/:id/desain-tiket` (SPEC: "Desain tiket"): logo, accent, date, and note, with a live preview. */
export default function TicketDesignPage() {
  return <EventWorkspace><Design /></EventWorkspace>
}

const draftOf = ({ logo_key: _logo, ...rest }: TicketDesign): TicketDesignInput => rest

function Design() {
  const event = useEvent()
  const canManage = useCanManage()
  const saved = draftOf(event.ticket_design)
  const logo = event.ticket_design.logo_key
  const [draft, setDraft] = useState<TicketDesignInput>(saved)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  useUnsavedForm(dirty, busy)
  const set = <K extends keyof TicketDesignInput>(key: K, value: TicketDesignInput[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const sample = `/acara/${event.slug}/contoh-tiket?pratinjau&desain=${encodeURIComponent(JSON.stringify(draft))}&v=${logo ?? ''}`

  async function save() {
    setBusy(true)
    // The server trims the note: keep the draft the same, or it would still look unsaved.
    const next = { ...draft, note: draft.note.replace(/\n{3,}/g, '\n\n').trim() }
    try { await request(`/api/admin/acara/${event.id}/desain-tiket`, 'PUT', next); setDraft(next); toast.success('Desain tiket disimpan.') }
    catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Desain tiket</h2>
        <p className="text-sm text-muted-foreground">Tampilan tiket di layar dan saat dicetak. Berlaku juga untuk tiket yang sudah terbit.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" asChild className="2xl:hidden"><a href="#pratinjau"><Monitor />Lihat pratinjau</a></Button>
        <Button variant="outline" asChild><a href={sample} target="_blank" rel="noreferrer"><Printer />Pratinjau cetak</a></Button>
        {canManage && <>
          {dirty && <span className="text-sm text-warning">Perubahan belum disimpan</span>}
          {dirty && <Button variant="outline" disabled={busy} onClick={() => setDraft(saved)}>Batalkan</Button>}
          <Button disabled={!dirty || busy} onClick={() => void save()}>Simpan</Button>
        </>}
      </div>
    </div>

    <div className="grid gap-6 2xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <fieldset disabled={!canManage} className="min-w-0 space-y-6">
        <Panel title="Logo" hint="Tanpa logo khusus, tiket memakai logo penyelenggara. Unggahan tersimpan langsung.">
          <div className="flex items-center justify-between gap-3"><Label htmlFor="ticket-logo">Tampilkan logo</Label>
            <Switch id="ticket-logo" checked={draft.show_logo} onCheckedChange={(v) => set('show_logo', v)} /></div>
          {draft.show_logo && (logo || canManage) && <ImageBox contain imageKey={logo} className="h-28" label="logo khusus"
            onUpload={async (file) => { await attempt(() => uploadImage(`/api/admin/acara/${event.id}/logo-tiket`, file, 512), 'Logo tiket diperbarui.') }}
            onRemove={logo ? async () => { await attempt(() => request(`/api/admin/acara/${event.id}/media/${logo}`, 'DELETE'), 'Logo tiket dihapus.') } : undefined} />}
        </Panel>

        <Panel title="Warna aksen" hint="Bawaan mengikuti warna halaman acara, lalu warna penyelenggara.">
          <AccentPicker value={draft.accent} onChange={(v) => set('accent', v)} />
        </Panel>

        <Panel title="Tanggal acara">
          <Select value={draft.date} onValueChange={(v) => set('date', v as TicketDateMode)} disabled={!canManage}>
            <SelectTrigger className="w-full" aria-label="Tanggal di tiket"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(TICKET_DATES).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </Panel>

        <Panel title="Catatan" hint="Mis. syarat masuk, petunjuk parkir, atau kontak panitia.">
          <Textarea aria-label="Catatan di tiket" rows={4} maxLength={MAX_TICKET_NOTE} value={draft.note} onChange={(e) => set('note', e.target.value)} />
          <p className="text-right text-xs tabular-nums text-muted-foreground">{draft.note.length}/{MAX_TICKET_NOTE}</p>
        </Panel>
      </fieldset>

      <Preview title="Pratinjau tiket" target={sample} desktopWidth={900} />
    </div>
  </div>
}

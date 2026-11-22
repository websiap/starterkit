/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ListFilter, Pencil, Plus, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { RuleAction, RuleField, RuleInfo, RuleInput, RuleList as Rules, RuleMatch, TelegramFormat } from '@/features/mailbox-rules/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'

const API = '/api/admin/mailbox-rules'
const FIELD: Record<RuleField, string> = { any: 'Semua surat', to: 'Penerima', from: 'Pengirim', subject: 'Subjek' }
const MATCH: Record<RuleMatch, string> = { contains: 'berisi', equals: 'sama dengan', starts: 'diawali', ends: 'diakhiri' }
const ACTION: Record<RuleAction, string> = { store: 'Simpan', forward: 'Teruskan', reject: 'Tolak', drop: 'Buang diam-diam' }
const ACTION_HINT: Record<RuleAction, string> = {
  store: 'Simpan seperti biasa, tanpa memeriksa aturan di bawahnya. Berguna sebagai pengecualian di atas aturan yang lebih luas.',
  forward: 'Kirim ke alamat lain lewat Email Routing. Alamat tujuan harus sudah diverifikasi di Cloudflare (Email Routing, Destination addresses). Jika gagal, surat disimpan di sini.',
  reject: 'Tolak dengan pesan gagal "Message rejected" ke pengirim. Penolakan ini permanen.',
  drop: 'Terima lalu buang: pengirim tidak tahu, surat tidak disimpan.',
}
const FORMAT: Record<TelegramFormat, { label: string; hint: string }> = {
  full: { label: 'Lengkap', hint: 'Pengirim, subjek, link, dan seluruh isi teks (sampai 5 pesan).' },
  short: { label: 'Ringkas + link', hint: 'Pengirim, subjek, link, dan cuplikan sekitar 300 karakter.' },
  notify: { label: 'Notifikasi saja', hint: 'Satu baris pengirim dan subjek, lalu link.' },
}
const short = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

const blank: RuleInput = {
  name: '', field: 'from', match: 'contains', value: '', action: 'store', forwardTo: '', keepCopy: true,
  telegram: false, telegramFormat: 'full', telegramRich: false, enabled: true,
}
const inputOf = ({ name, field, match, value, action, forwardTo, keepCopy, telegram, telegramFormat, telegramRich, enabled }: RuleInfo): RuleInput =>
  ({ name, field, match, value, action, forwardTo, keepCopy, telegram, telegramFormat, telegramRich, enabled })
/** Telegram only for a message that is stored. */
const canTelegram = (rule: Pick<RuleInput, 'action' | 'keepCopy'>) => rule.action === 'store' || (rule.action === 'forward' && rule.keepCopy)


/** `/admin/rules`: rules checked in order on each incoming message; the first that matches decides. */
export default function RuleList() {
  const { data, error } = useQuery<Rules>({ queryKey: [API] })
  const [editing, setEditing] = useState<RuleInfo | 'new' | null>(null)
  const [removing, setRemoving] = useState<RuleInfo | null>(null)

  async function act(run: () => Promise<unknown>) {
    try { await run() } catch (failure) { toast.error((failure as Error).message) }
  }
  const items = data?.items ?? []

  return <div className="space-y-6">
    <PageHeader title="Aturan" description="Diperiksa berurutan dari atas untuk setiap surat yang masuk, sebelum surat disimpan. Aturan pertama yang cocok yang menentukan; tanpa aturan yang cocok, surat disimpan. Aturan juga memilih surat yang dikirim ke Telegram."
      actions={<Button onClick={() => setEditing('new')}><Plus />Aturan baru</Button>} />
    {error && <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <Skeleton className="h-40 w-full" />}
    {data && !items.length && <EmptyState icon={ListFilter} title="Belum ada aturan" description="Semua surat ke alamat yang aktif disimpan. Tambahkan aturan untuk meneruskan, menolak, atau membuang surat tertentu."
      action={<Button onClick={() => setEditing('new')}><Plus />Aturan baru</Button>} />}
    {items.length > 0 && <div className="rounded-lg border">
      <Table>
        <TableHeader><TableRow>
          <TableHead className="w-10">#</TableHead><TableHead>Jika</TableHead><TableHead>Maka</TableHead><TableHead>Cocok</TableHead><TableHead>Aktif</TableHead><TableHead className="w-40" />
        </TableRow></TableHeader>
        <TableBody>
          {items.map((rule, index) => <TableRow key={rule.id} className={rule.enabled ? undefined : 'text-muted-foreground'}>
            <TableCell>{index + 1}</TableCell>
            <TableCell className="max-w-72">
              {rule.name && <div className="truncate font-medium">{rule.name}</div>}
              <div className="truncate text-sm">{rule.field === 'any' ? 'Semua surat' : <>{FIELD[rule.field]} {MATCH[rule.match]} <span className="font-mono">“{rule.value}”</span></>}</div>
            </TableCell>
            <TableCell className="max-w-64 truncate"><Badge variant={rule.action === 'reject' || rule.action === 'drop' ? 'destructive' : 'secondary'} className="mr-1">{ACTION[rule.action]}</Badge>
              {rule.action === 'forward' && <span className="text-xs">ke <span className="font-mono">{rule.forwardTo}</span>{rule.keepCopy ? ', simpan salinan' : ''}</span>}
              {rule.telegram && <Badge variant="outline" className="ml-1"><Send className="size-3" />Telegram · {FORMAT[rule.telegramFormat].label}</Badge>}</TableCell>
            <TableCell className="text-sm" title={rule.last_hit_at ? `Terakhir ${short.format(new Date(rule.last_hit_at * 1000))}` : undefined}>{rule.hits}</TableCell>
            <TableCell><Switch checked={rule.enabled} aria-label={`Aktifkan aturan ${index + 1}`}
              onCheckedChange={enabled => act(() => request(`${API}/${rule.id}`, 'PUT', { ...inputOf(rule), enabled }))} /></TableCell>
            <TableCell className="text-right whitespace-nowrap">
              <Button variant="ghost" size="icon-sm" disabled={index === 0} aria-label={`Naikkan aturan ${index + 1}`} onClick={() => act(() => request(`${API}/${rule.id}/move`, 'POST', { direction: 'up' }))}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-sm" disabled={index === items.length - 1} aria-label={`Turunkan aturan ${index + 1}`} onClick={() => act(() => request(`${API}/${rule.id}/move`, 'POST', { direction: 'down' }))}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Ubah aturan ${index + 1}`} onClick={() => setEditing(rule)}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" className="text-destructive" aria-label={`Hapus aturan ${index + 1}`} onClick={() => setRemoving(rule)}><Trash2 /></Button>
            </TableCell>
          </TableRow>)}
        </TableBody>
      </Table>
    </div>}

    <RuleDialog rule={editing} domain={data?.domain ?? ''} onClose={() => setEditing(null)} />
    <ConfirmDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title="Hapus aturan ini?" description="Surat yang cocok dengannya akan diperiksa oleh aturan berikutnya, atau disimpan."
      onConfirm={async () => { if (removing) { await request(`${API}/${removing.id}`, 'DELETE'); toast.success('Aturan dihapus.') } }} />
  </div>
}

function RuleDialog({ rule, domain, onClose }: { rule: RuleInfo | 'new' | null; domain: string; onClose: () => void }) {
  const [form, setForm] = useState<RuleInput>(blank)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (rule) { setForm(rule === 'new' ? blank : inputOf(rule)); setProblem('') }
  }, [rule])
  const set = <K extends keyof RuleInput>(key: K, value: RuleInput[K]) => setForm(current => ({ ...current, [key]: value }))

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setProblem('')
    try {
      const body = { ...form, telegram: form.telegram && canTelegram(form) }
      if (rule === 'new') await request(API, 'POST', body)
      else if (rule) await request(`${API}/${rule.id}`, 'PUT', body)
      toast.success(rule === 'new' ? 'Aturan dibuat.' : 'Aturan disimpan.')
      onClose()
    } catch (failure) { setProblem((failure as Error).message) } finally { setBusy(false) }
  }

  const placeholder = form.field === 'to' ? `tagihan@${domain || 'contoh.id'}` : form.field === 'from' ? 'promo@toko.example' : 'undian berhadiah'
  return <Dialog open={rule !== null} onOpenChange={open => { if (!open && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{rule === 'new' ? 'Aturan baru' : 'Ubah aturan'}</DialogTitle>
          <DialogDescription>Huruf besar dan kecil tidak dibedakan. Pengirim dicocokkan dengan alamat dan namanya.</DialogDescription>
        </DialogHeader>
        {problem && <Alert variant="destructive"><AlertDescription>{problem}</AlertDescription></Alert>}
        <div className="space-y-2"><Label htmlFor="rule-name">Nama (opsional)</Label><Input id="rule-name" value={form.name} maxLength={60} onChange={event => set('name', event.target.value)} placeholder="Tagihan ke bendahara" /></div>
        <div className="space-y-2">
          <Label htmlFor="rule-value">Jika</Label>
          <div className={cn('grid gap-2', form.field !== 'any' && 'sm:grid-cols-[8rem_9rem_1fr]')}>
            <Select value={form.field} onValueChange={value => set('field', value as RuleField)}>
              <SelectTrigger aria-label="Bagian surat"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(FIELD).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
            {form.field !== 'any' && <>
            <Select value={form.match} onValueChange={value => set('match', value as RuleMatch)}>
              <SelectTrigger aria-label="Cara mencocokkan"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(MATCH).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
            </Select>
            <Input id="rule-value" value={form.value} required maxLength={200} onChange={event => set('value', event.target.value)} placeholder={placeholder} autoComplete="off" />
            </>}
          </div>
        </div>
        <div className="space-y-2">
          <Label>Maka</Label>
          <Select value={form.action} onValueChange={value => set('action', value as RuleAction)}>
            <SelectTrigger aria-label="Tindakan"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(ACTION).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
          <p className="text-sm text-muted-foreground">{ACTION_HINT[form.action]}</p>
        </div>
        {form.action === 'forward' && <>
          <div className="space-y-2"><Label htmlFor="rule-to">Teruskan ke</Label><Input id="rule-to" type="email" value={form.forwardTo} required maxLength={254} onChange={event => set('forwardTo', event.target.value)} placeholder="bendahara@gmail.com" /></div>
          <div className="flex items-center gap-3"><Switch id="rule-copy" checked={form.keepCopy} onCheckedChange={checked => set('keepCopy', checked)} /><Label htmlFor="rule-copy">Simpan salinan di sini juga</Label></div>
        </>}
        {canTelegram(form) && <div className="space-y-3 rounded-md border p-3">
          <div className="flex items-center gap-3"><Switch id="rule-telegram" checked={form.telegram} onCheckedChange={checked => set('telegram', checked)} /><Label htmlFor="rule-telegram">Kirim juga ke Telegram</Label></div>
          {form.telegram && <>
            <div className="space-y-2">
              <Select value={form.telegramFormat} onValueChange={value => set('telegramFormat', value as TelegramFormat)}>
                <SelectTrigger aria-label="Format Telegram"><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(FORMAT).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-sm text-muted-foreground">{FORMAT[form.telegramFormat].hint}</p>
            </div>
            <div className="flex items-center gap-3"><Switch id="rule-rich" checked={form.telegramRich} onCheckedChange={checked => set('telegramRich', checked)} /><Label htmlFor="rule-rich">Teks rapi (label tebal)</Label></div>
            <p className="text-xs text-muted-foreground">Chat tujuan dan tombol jeda ada di menu <a className="underline" href="/admin/telegram">Telegram</a>.</p>
          </>}
        </div>}
        <div className="flex items-center gap-3"><Switch id="rule-enabled" checked={form.enabled} onCheckedChange={checked => set('enabled', checked)} /><Label htmlFor="rule-enabled">Aktif</Label></div>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy || (form.field !== 'any' && !form.value.trim())}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

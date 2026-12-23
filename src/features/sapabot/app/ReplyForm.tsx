/** @jsxImportSource react */
import { useRef, useState, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { LineEditor, rowKey, type LineColumn } from '@/ui/line-editor/LineEditor'
import { request } from '@/ui/shared'
import {
  DEFAULT_AI_TEXT, DEFAULT_HUMAN_TEXT, MAX_BODY, MAX_LABEL, MAX_NAME, MAX_OPTIONS, keywordWarnings, normalizeText,
  type AutoKind, type AutoReplyItem, type MatchMode, type OptionAction,
} from '../auto/contract'

const API = '/api/sapabot/auto-replies'
export const KIND_LABELS: Record<AutoKind, string> = { reply: 'Balasan', menu: 'Menu' }
const MODES: Record<MatchMode, { label: string; hint: string }> = {
  word: { label: 'Mengandung kata', hint: '"harga" cocok dengan "berapa harga kopi", tidak dengan "harganya".' },
  exact: { label: 'Sama persis', hint: 'Cocok hanya kalau seluruh pesan sama dengan kata kunci.' },
  contains: { label: 'Mengandung', hint: 'Cocok juga di tengah kata: "harga" cocok dengan "harganya".' },
}
const ACTIONS: Record<OptionAction, string> = { open: 'Buka', ai: 'Tanya AI', human: 'Hubungi tim' }
/** The first choice of the target picker: write a reply that does not exist yet. */
const NEW = 'new'

type OptionRow = { key: string; id: number | null; label: string; action: OptionAction; target: ComboboxOption | null; body: string }
const newOption = (): OptionRow => ({ key: rowKey(), id: null, label: '', action: 'open', target: null, body: '' })
const asChoice = ({ id, name, kind, enabled }: Pick<AutoReplyItem, 'id' | 'name' | 'kind' | 'enabled'>): ComboboxOption => ({
  value: String(id), label: name, hint: enabled ? KIND_LABELS[kind] : `${KIND_LABELS[kind]}, nonaktif`,
})

/** Makes or changes one reply or menu. `item` null makes a new one of this `kind`. */
export function ReplyForm({ kind, item, items, onClose }: { kind: AutoKind; item: AutoReplyItem | null; items: AutoReplyItem[]; onClose: () => void }) {
  const [initial] = useState(() => ({
    name: item?.name ?? '',
    body: item?.body ?? '',
    matchMode: item?.matchMode ?? 'word',
    keywords: item?.keywords.join(', ') ?? '',
    isWelcome: item?.isWelcome ?? false,
    enabled: item?.enabled ?? true,
    options: item?.options.map((option): OptionRow => {
      const target = items.find(other => other.id === option.targetId)
      return { key: rowKey(), id: option.id, label: option.label, action: option.action, target: target ? asChoice(target) : null, body: option.body ?? '' }
    }) ?? [newOption()],
  }))
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const change = (patch: Partial<typeof form>) => setForm(before => ({ ...before, ...patch }))
  const [draft, setDraft] = useState<{ name: string; done: (made: ComboboxOption | null) => void } | null>(null)
  const writeNew = (name: string) => new Promise<ComboboxOption | null>(done => setDraft({ name, done }))

  const keywords = [...new Set(form.keywords.split(/[,\n]/).map(normalizeText).filter(Boolean))]
  const place = item ? items.findIndex(other => other.id === item.id) : items.length
  const warnings = keywordWarnings({ keywords }, items.slice(0, place))
  const welcome = items.find(other => other.isWelcome && other.id !== item?.id)

  async function save() {
    setSaving(true)
    try {
      const { name, body, matchMode, isWelcome, enabled, options } = form
      await request(item ? `${API}/${item.id}` : API, item ? 'PUT' : 'POST', {
        kind, name, body, matchMode, keywords, isWelcome, enabled,
        options: kind === 'menu' ? options.map(o => ({ id: o.id, label: o.label, action: o.action, targetId: o.target ? Number(o.target.value) : null, body: o.body })) : [],
      })
      toast.success(`${KIND_LABELS[kind]} disimpan.`)
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.')
    } finally {
      setSaving(false)
    }
  }

  const findTargets = async (query: string): Promise<ComboboxOption[]> => {
    const wanted = normalizeText(query)
    const found = items.filter(other => other.id !== item?.id && normalizeText(other.name).includes(wanted)).map(asChoice)
    return wanted ? found : [{ value: NEW, label: 'Tulis balasan baru…' }, ...found]
  }

  const columns: LineColumn<OptionRow>[] = [
    {
      id: 'label', header: 'Label', width: 'minmax(8rem, 1fr)',
      cell: (row, update) => <Input value={row.label} maxLength={MAX_LABEL} onChange={event => update({ label: event.target.value })} aria-label="Label pilihan" />,
    },
    {
      id: 'action', header: 'Tindakan', width: '9.5rem',
      cell: (row, update) => (
        <Select value={row.action} onValueChange={value => update({ action: value as OptionAction })}>
          <SelectTrigger className="w-full" aria-label="Tindakan pilihan"><SelectValue /></SelectTrigger>
          <SelectContent>{Object.entries(ACTIONS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
        </Select>
      ),
    },
    {
      id: 'target', header: 'Balasan, menu, atau teks', width: 'minmax(12rem, 1.5fr)', wideOnCard: true,
      cell: (row, update) => row.action === 'open' ? (
        <Combobox
          value={row.target} search={findTargets} placeholder="Pilih balasan atau menu…" aria-label="Balasan atau menu yang dibuka"
          createLabel="Tulis balasan baru" onCreate={writeNew}
          onChange={option => {
            if (option?.value !== NEW) return update({ target: option })
            void writeNew('').then(made => { if (made) update({ target: made }) })
          }}
        />
      ) : (
        <Textarea
          value={row.body} maxLength={MAX_BODY} className="min-h-9 py-1.5" aria-label="Teks yang dikirim"
          placeholder={row.action === 'ai' ? DEFAULT_AI_TEXT : DEFAULT_HUMAN_TEXT} onChange={event => update({ body: event.target.value })}
        />
      ),
    },
  ]

  return (
    <>
      <FormSheet
        open wide={kind === 'menu'} onOpenChange={open => { if (!open) onClose() }} busy={saving} onSubmit={() => void save()}
        title={`${item ? 'Edit' : 'Tambah'} ${KIND_LABELS[kind].toLowerCase()}`}
        description={kind === 'menu' ? 'Pesan dengan pilihan yang bisa ditekan atau diketik angkanya.' : 'Pesan tetap yang dikirim kata demi kata, tanpa AI.'}
        dirty={JSON.stringify(form) !== JSON.stringify(initial)}
      >
        <Field id="reply-name" label="Nama" hint="Hanya dilihat tim, tidak dikirim ke pelanggan.">
          <Input id="reply-name" value={form.name} maxLength={MAX_NAME} onChange={event => change({ name: event.target.value })} />
        </Field>
        <Field id="reply-body" label="Isi pesan" hint={`${form.body.length.toLocaleString('id-ID')} dari ${MAX_BODY.toLocaleString('id-ID')} karakter`}>
          <Textarea id="reply-body" value={form.body} maxLength={MAX_BODY} className="min-h-28" onChange={event => change({ body: event.target.value })} />
        </Field>
        {kind === 'menu' && (
          <div className="space-y-1.5">
            <p className="text-sm font-medium">Pilihan</p>
            <LineEditor
              rows={form.options} columns={columns} newRow={newOption} addLabel="Tambah pilihan"
              onChange={options => options.length > MAX_OPTIONS ? toast.error(`Menu perlu 1 sampai ${MAX_OPTIONS} pilihan.`) : change({ options })}
            />
            <p className="text-xs text-muted-foreground">
              Maksimal {MAX_OPTIONS} pilihan, label maksimal {MAX_LABEL} karakter. Nomor, &ldquo;Kembali&rdquo;, dan &ldquo;Menu utama&rdquo; ditambahkan otomatis.
            </p>
          </div>
        )}
        <Field id="reply-keywords" label="Kata kunci" hint="Pisahkan dengan koma. Kosongkan kalau hanya dibuka dari menu.">
          <Input id="reply-keywords" value={form.keywords} placeholder="harga, daftar harga" onChange={event => change({ keywords: event.target.value })} />
          {warnings.map(warning => <Warning key={warning}>{warning}</Warning>)}
        </Field>
        <Field id="reply-mode" label="Cara mencocokkan" hint={MODES[form.matchMode].hint}>
          <Select value={form.matchMode} onValueChange={value => change({ matchMode: value as MatchMode })}>
            <SelectTrigger id="reply-mode" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(MODES).map(([value, { label }]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Toggle
          label="Sapaan pertama" checked={form.isWelcome} onChange={isWelcome => change({ isWelcome })}
          hint={welcome ? `Dikirim saat pelanggan baru pertama kali menulis. Menggantikan "${welcome.name}".` : 'Dikirim saat pelanggan baru pertama kali menulis.'}
        />
        <Toggle label="Aktif" checked={form.enabled} onChange={enabled => change({ enabled })} hint="Yang nonaktif tidak dikirim, dan pilihannya tidak tampil di menu." />
      </FormSheet>
      {draft && <NewReply name={draft.name} onDone={made => { draft.done(made); setDraft(null) }} />}
    </>
  )
}

/** Writes a reply for an option without leaving the menu. It is saved at once, without keywords. */
function NewReply({ name: suggested, onDone }: { name: string; onDone: (made: ComboboxOption | null) => void }) {
  const [name, setName] = useState(suggested)
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const bodyField = useRef<HTMLTextAreaElement>(null)

  async function save() {
    setSaving(true)
    try {
      const { item } = await request<{ item: AutoReplyItem }>(API, 'POST', { kind: 'reply', name, body })
      onDone(asChoice(item))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Gagal menyimpan. Coba lagi.')
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onDone(null) }}>
      <DialogContent onOpenAutoFocus={event => { if (suggested) { event.preventDefault(); bodyField.current?.focus() } }}>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (!saving) void save() }}>
          <DialogHeader>
            <DialogTitle>Tulis balasan baru</DialogTitle>
            <DialogDescription>Langsung disimpan dan masuk ke daftar. Formulir menu tetap terbuka.</DialogDescription>
          </DialogHeader>
          <Field id="new-name" label="Nama">
            <Input id="new-name" value={name} maxLength={MAX_NAME} onChange={event => setName(event.target.value)} />
          </Field>
          <Field id="new-body" label="Isi pesan">
            <Textarea id="new-body" ref={bodyField} value={body} maxLength={MAX_BODY} className="max-h-72 min-h-28" onChange={event => setBody(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onDone(null)}>Batal</Button>
            <Button type="submit" disabled={saving}>Simpan balasan</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-lg border p-3">
      <span className="space-y-0.5">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  )
}

export function Warning({ children }: { children: ReactNode }) {
  return <p className="flex items-start gap-1.5 text-xs text-warning"><TriangleAlert className="mt-0.5 size-3.5 shrink-0" />{children}</p>
}

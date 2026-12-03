/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { RULE_LIMITS, type Product, type Rule } from '@/features/feedback/contract'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RequestError, queryClient, request, useUnsaved } from '@/ui/shared'

const fieldErrors = (error: unknown) => (error instanceof RequestError ? (error.data as { errors?: Record<string, string> }).errors : undefined)
  ?? { form: error instanceof Error ? error.message : 'Gagal menyimpan.' }

export type AiState = { baseUrl: string; keySet: boolean; model: string }
export const useAiState = () => useQuery<AiState & { usage: unknown[] }>({ queryKey: ['/api/admin/feedback/ai'] })

/** The product's AI tab: on or off, its model, the assistant's name and extra instructions, and daily limits. */
export function AiSettings({ product }: { product: Product }) {
  const s = product.settings
  const provider = useAiState().data
  const initial = { aiEnabled: product.ai_enabled, aiModel: product.ai_model ?? '', assistantName: s.assistantName, aiInstructions: s.aiInstructions,
    aiMessagesPerVisitorDay: s.aiMessagesPerVisitorDay, aiTurnsPerDay: s.aiTurnsPerDay }
  const [form, setForm] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(initial)
  useUnsaved(dirty, busy)
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(current => ({ ...current, [key]: value }))
  const ready = provider && provider.baseUrl && provider.keySet && (form.aiModel || provider.model)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || !dirty) return
    setBusy(true); setErrors({})
    try {
      const { aiEnabled, aiModel, ...settings } = form
      await request(`/api/admin/feedback/products/${product.id}`, 'PUT', { aiEnabled, aiModel: aiModel.trim() || null, settings })
      toast.success('Tersimpan.')
    } catch (error) { setErrors(fieldErrors(error)) } finally { setBusy(false) }
  }

  const error = (key: string) => errors[key] ?? errors[`settings.${key}`]
  const field = (key: 'aiMessagesPerVisitorDay' | 'aiTurnsPerDay', label: string, help: string) => <div className="space-y-2">
    <Label htmlFor={`fb-${key}`}>{label}</Label>
    <Input id={`fb-${key}`} type="number" inputMode="numeric" min={1} value={form[key]} onChange={event => set(key, Number(event.target.value))} aria-invalid={Boolean(error(key))} />
    <p className="text-xs text-muted-foreground">{help}</p>
    {error(key) && <p className="text-sm text-destructive">{error(key)}</p>}
  </div>

  return <Card>
    <CardHeader>
      <CardTitle>Asisten AI</CardTitle>
      <CardDescription>Menjawab pesan di widget dari pusat bantuan, mencatat masukan, dan meneruskan ke tim bila perlu.</CardDescription>
    </CardHeader>
    <CardContent>
      <form onSubmit={save} className="max-w-xl space-y-5" noValidate>
        {provider && !ready && <p role="status" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
          Penyedia AI belum lengkap, jadi semua pesan langsung ke tim. Atur di <Link to="/admin/feedback/ai" className="underline">Asisten AI</Link>.</p>}
        <label className="flex items-center gap-3 text-sm font-medium">
          <Switch checked={form.aiEnabled} onCheckedChange={value => set('aiEnabled', value)} />AI menjawab lebih dulu
        </label>
        <div className="space-y-2">
          <Label htmlFor="fb-ai-model">Model</Label>
          <Input id="fb-ai-model" value={form.aiModel} maxLength={200} onChange={event => set('aiModel', event.target.value)} placeholder={provider?.model ? `Bawaan: ${provider.model}` : 'Bawaan penyedia'} aria-invalid={Boolean(error('aiModel'))} />
          <p className="text-xs text-muted-foreground">Kosongkan untuk memakai model bawaan.</p>
          {error('aiModel') && <p className="text-sm text-destructive">{error('aiModel')}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="fb-assistant">Nama asisten</Label>
          <Input id="fb-assistant" value={form.assistantName} maxLength={40} onChange={event => set('assistantName', event.target.value)} aria-invalid={Boolean(error('assistantName'))} />
          {error('assistantName') && <p className="text-sm text-destructive">{error('assistantName')}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="fb-instructions">Instruksi tambahan</Label>
          <Textarea id="fb-instructions" rows={6} value={form.aiInstructions} maxLength={4000} onChange={event => set('aiInstructions', event.target.value)} aria-invalid={Boolean(error('aiInstructions'))}
            placeholder="Contoh: Sapa dengan 'Kak'. Jangan menjanjikan tanggal rilis." />
          <p className="text-xs text-muted-foreground">Gaya bahasa dan hal yang perlu diingat asisten. Kapan harus meneruskan ke tim diatur di tab Aturan.</p>
          {error('aiInstructions') && <p className="text-sm text-destructive">{error('aiInstructions')}</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('aiMessagesPerVisitorDay', 'Jawaban AI per pengguna per hari', 'Lewat batas ini, pesan pengguna langsung ke tim.')}
          {field('aiTurnsPerDay', 'Jawaban AI per hari (produk)', 'Batas biaya: lewat batas ini, semua pesan langsung ke tim.')}
        </div>
        {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        <Button type="submit" disabled={busy || !dirty}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </form>
    </CardContent>
  </Card>
}

const EMPTY_RULE = { title: '', whenText: '', instruction: '', enabled: true }
type RuleForm = typeof EMPTY_RULE

/** The product's Aturan tab: when the AI must hand the conversation to the team, at most 20, checked in order. */
export function RulesSettings({ product }: { product: Product }) {
  const key = `/api/admin/feedback/rules?productId=${product.id}`
  const { data: rules, error } = useQuery<Rule[]>({ queryKey: [key] })
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [removing, setRemoving] = useState<Rule | null>(null)
  const refresh = () => queryClient.invalidateQueries({ queryKey: [key] })

  async function toggle(rule: Rule, enabled: boolean) {
    try {
      await request(`/api/admin/feedback/rules/${rule.id}`, 'PUT', { productId: product.id, title: rule.title, whenText: rule.when_text, instruction: rule.instruction, enabled })
      await refresh()
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') }
  }

  return <Card>
    <CardHeader>
      <CardTitle>Aturan</CardTitle>
      <CardDescription>Kapan asisten harus meneruskan percakapan ke tim, misalnya permintaan refund atau keluhan tagihan. Paling banyak {RULE_LIMITS.count} aturan.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-3">
      {error && <p role="alert" className="text-destructive">{error.message}</p>}
      {!rules && !error && <p role="status" className="text-sm text-muted-foreground">Memuat aturan…</p>}
      {rules?.length === 0 && editing !== 'new' && <p className="text-sm text-muted-foreground">Belum ada aturan. Asisten tetap meneruskan ke tim jika pengguna memintanya.</p>}
      <ul className="space-y-2">
        {rules?.map(rule => editing === rule.id
          ? <li key={rule.id}><RuleEditor product={product} rule={rule} onDone={() => { setEditing(null); void refresh() }} /></li>
          : <li key={rule.id} className="flex items-start gap-3 rounded-lg border p-3">
              <Switch checked={rule.enabled} onCheckedChange={value => void toggle(rule, value)} aria-label={`Aturan ${rule.title} aktif`} className="mt-0.5" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">{rule.title}</p>
                <p className="text-muted-foreground"><span className="font-medium">Ketika:</span> {rule.when_text}</p>
                {rule.instruction && <p className="text-muted-foreground"><span className="font-medium">Lakukan:</span> {rule.instruction}</p>}
              </div>
              <Button variant="ghost" size="icon" aria-label={`Ubah ${rule.title}`} onClick={() => setEditing(rule.id)}><Pencil /></Button>
              <Button variant="ghost" size="icon" aria-label={`Hapus ${rule.title}`} onClick={() => setRemoving(rule)}><Trash2 /></Button>
            </li>)}
        {editing === 'new' && <li><RuleEditor product={product} onDone={() => { setEditing(null); void refresh() }} /></li>}
      </ul>
      {editing === null && (rules?.length ?? 0) < RULE_LIMITS.count && <Button variant="outline" onClick={() => setEditing('new')}><Plus />Tambah aturan</Button>}
      <ConfirmDialog open={removing !== null} onOpenChange={open => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus" title={`Hapus aturan ${removing?.title ?? ''}?`}
        description="Percakapan yang pernah diteruskan karena aturan ini tetap ada."
        onConfirm={async () => { await request(`/api/admin/feedback/rules/${removing!.id}?productId=${product.id}`, 'DELETE'); await refresh(); toast.success('Aturan dihapus.') }} />
    </CardContent>
  </Card>
}

function RuleEditor({ product, rule, onDone }: { product: Product; rule?: Rule; onDone: () => void }) {
  const [form, setForm] = useState<RuleForm>(rule ? { title: rule.title, whenText: rule.when_text, instruction: rule.instruction, enabled: rule.enabled } : EMPTY_RULE)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useUnsaved(true, busy)
  const set = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => setForm(current => ({ ...current, [key]: value }))

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setErrors({})
    try {
      if (rule) await request(`/api/admin/feedback/rules/${rule.id}`, 'PUT', { productId: product.id, ...form })
      else await request('/api/admin/feedback/rules', 'POST', { productId: product.id, ...form })
      toast.success('Aturan tersimpan.')
      onDone()
    } catch (error) { setErrors(fieldErrors(error)) } finally { setBusy(false) }
  }

  return <form onSubmit={save} className="space-y-3 rounded-lg border p-3" noValidate>
    <div className="space-y-1.5">
      <Label htmlFor="fb-rule-title">Judul</Label>
      <Input id="fb-rule-title" value={form.title} maxLength={RULE_LIMITS.title} onChange={event => set('title', event.target.value)} aria-invalid={Boolean(errors.title)} placeholder="Refund" autoFocus />
      {errors.title && <p className="text-sm text-destructive">{errors.title}</p>}
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="fb-rule-when">Ketika</Label>
      <Textarea id="fb-rule-when" rows={2} value={form.whenText} maxLength={RULE_LIMITS.when} onChange={event => set('whenText', event.target.value)} aria-invalid={Boolean(errors.whenText)}
        placeholder="Pengguna meminta pengembalian dana atau membatalkan langganan." />
      {errors.whenText && <p className="text-sm text-destructive">{errors.whenText}</p>}
    </div>
    <div className="space-y-1.5">
      <Label htmlFor="fb-rule-instruction">Instruksi (opsional)</Label>
      <Textarea id="fb-rule-instruction" rows={2} value={form.instruction} maxLength={RULE_LIMITS.instruction} onChange={event => set('instruction', event.target.value)} aria-invalid={Boolean(errors.instruction)}
        placeholder="Sampaikan bahwa tim keuangan membalas di hari kerja." />
      {errors.instruction && <p className="text-sm text-destructive">{errors.instruction}</p>}
    </div>
    <label className="flex items-center gap-2 text-sm"><Switch checked={form.enabled} onCheckedChange={value => set('enabled', value)} />Aktif</label>
    {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
    <div className="flex gap-2">
      <Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      <Button type="button" variant="ghost" onClick={onDone}>Batal</Button>
    </div>
  </form>
}

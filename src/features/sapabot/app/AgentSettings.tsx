/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AlertTriangle, BookOpen, CheckCircle2, ChevronRight, KeyRound, MessageSquare, Pencil, PlugZap, Smile, type LucideIcon } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { validateSetting, type SecretState, type SettingsMap } from '@/features/settings/contract'
import { SecretField, SettingField } from '@/features/settings/admin/SettingField'
import { FormSheet } from '@/ui/FormSheet'
import { Button } from '@/ui/components/button'
import { RequestError, request, useUnsaved } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { retiringOpenAiModel } from '../agent/provider'
import { agentRegistry } from '../agent/settings'
import type { ConnectionTest } from '../contract'
import { settingsSaved } from './test-chat'

export type SectionId = 'identitas' | 'pengetahuan' | 'koneksi' | 'balasan'
type Key = `sapabot.${string}`
/** The value of a setting as the form or the card shows it; of a key only whether there is one. */
type Read = (key: Key) => unknown
type Row = { label: string; text: string; missing?: boolean }

const definitionOf = (key: string) => agentRegistry.settings[key as Key]!
const optionOf = (key: Key, read: Read) => {
  const definition = definitionOf(key)
  return definition.type === 'select' ? definition.options.find(option => option.value === read(key))?.label ?? '' : ''
}
const filled = (value: unknown) => typeof value === 'string' ? value.trim() !== '' : value === true
const written = (value: unknown, none: string, missing = false): Pick<Row, 'text' | 'missing'> =>
  filled(value) ? { text: `Terisi, ${String(value).trim().length.toLocaleString('id-ID')} huruf` } : { text: none, missing }
const usesGateway = (read: Read) => [read('sapabot.aiBaseUrl'), read('sapabot.aiFallbackBaseUrl')].some(url => String(url).includes('gateway.ai.cloudflare.com'))

interface Section {
  title: string
  description: string
  icon: LucideIcon
  /**
   * The settings that matter for what is chosen: at once, and under "Lanjutan". `had` tells what is stored, so that a field
   * does not vanish while its owner empties it.
   */
  fields: (read: Read, had: Read) => { main: Key[]; advanced: Key[] }
  rows: (read: Read) => Row[]
}

export const SECTIONS: Record<SectionId, Section> = {
  identitas: {
    title: 'Identitas & gaya bahasa',
    description: 'Siapa bot Anda dan bagaimana ia berbicara.',
    icon: Smile,
    fields: () => ({ main: ['sapabot.botName', 'sapabot.businessName', 'sapabot.niche', 'sapabot.tone', 'sapabot.botLanguage'], advanced: [] }),
    rows: read => [
      { label: 'Nama asisten', text: String(read('sapabot.botName')) },
      { label: 'Nama bisnis', text: String(read('sapabot.businessName')) || 'Belum diisi', missing: !read('sapabot.businessName') },
      { label: 'Jenis usaha', text: optionOf('sapabot.niche', read) },
      { label: 'Gaya bahasa', text: `${optionOf('sapabot.tone', read)}, ${optionOf('sapabot.botLanguage', read)}` },
    ],
  },
  pengetahuan: {
    title: 'Pengetahuan & instruksi',
    description: 'Yang selalu diketahui bot, dan aturan khusus dari Anda.',
    icon: BookOpen,
    fields: () => ({ main: ['sapabot.businessContext', 'sapabot.customInstructions'], advanced: ['sapabot.systemPromptOverride'] }),
    rows: read => [
      { label: 'Profil bisnis', ...written(read('sapabot.businessContext'), 'Belum diisi', true) },
      { label: 'Instruksi tambahan', ...written(read('sapabot.customInstructions'), 'Tidak ada') },
      { label: 'System prompt', text: filled(read('sapabot.systemPromptOverride')) ? 'Ditulis sendiri' : 'Bawaan aplikasi' },
    ],
  },
  koneksi: {
    title: 'Koneksi AI',
    description: 'Penyedia AI, kunci, penyedia cadangan, dan batas biaya.',
    icon: KeyRound,
    fields: (read, had) => {
      const has = (key: Key) => filled(read(key)) || filled(had(key))
      const place = (key: Key, now: boolean) => ({ main: now ? [key] : [], advanced: now ? [] : [key] })
      const address = place('sapabot.aiBaseUrl', ['auto', 'openai'].includes(String(read('sapabot.aiProvider'))) || has('sapabot.aiBaseUrl'))
      const backup = String(read('sapabot.aiFallbackProvider'))
      const backupAddress = place('sapabot.aiFallbackBaseUrl', backup === 'openai' || has('sapabot.aiFallbackBaseUrl'))
      return {
        main: [
          'sapabot.aiProvider', 'sapabot.aiApiKey', ...address.main,
          'sapabot.aiFallbackProvider', ...(backup === 'none' ? [] : ['sapabot.aiFallbackApiKey', ...backupAddress.main] as Key[]),
          'sapabot.aiMonthlyBudgetUsd', ...(Number(read('sapabot.aiMonthlyBudgetUsd')) > 0 ? ['sapabot.aiOverBudget'] as Key[] : []),
        ],
        advanced: [
          'sapabot.aiModelFast', 'sapabot.aiModelSmart', 'sapabot.aiModelOverride', 'sapabot.aiTemperature',
          ...address.advanced, ...(backup === 'none' ? [] : backupAddress.advanced),
          ...(usesGateway(read) || has('sapabot.aiGatewayToken') ? ['sapabot.aiGatewayToken'] as Key[] : []),
        ],
      }
    },
    rows: read => {
      const limit = Number(read('sapabot.aiMonthlyBudgetUsd'))
      const models = [read('sapabot.aiModelFast'), read('sapabot.aiModelSmart')].filter(filled)
      const backup = read('sapabot.aiFallbackProvider') !== 'none'
      return [
        { label: 'Penyedia', text: optionOf('sapabot.aiProvider', read) },
        { label: 'Kunci API', text: read('sapabot.aiApiKey') ? 'Tersimpan' : 'Belum diisi', missing: !read('sapabot.aiApiKey') },
        { label: 'Model', text: models.length ? [...new Set(models)].join(', ') : 'Bawaan penyedia' },
        {
          label: 'Penyedia cadangan', missing: backup && !read('sapabot.aiFallbackApiKey'),
          text: `${optionOf('sapabot.aiFallbackProvider', read)}${backup && !read('sapabot.aiFallbackApiKey') ? ', kuncinya belum diisi' : ''}`,
        },
        { label: 'Batas biaya per bulan', text: limit > 0 ? `$${limit.toLocaleString('id-ID')}, lalu ${optionOf('sapabot.aiOverBudget', read).replace(/^./, letter => letter.toLowerCase())}` : 'Tanpa batas' },
      ]
    },
  },
  balasan: {
    title: 'Cara membalas',
    description: 'Kecepatan, panjang jawaban, dan kapan tim Anda dipanggil.',
    icon: MessageSquare,
    fields: () => ({
      main: ['sapabot.fallbackMessage', 'sapabot.escalationKeywords', 'sapabot.followupEnabled', 'sapabot.bufferSeconds', 'sapabot.maxChunks'],
      advanced: ['sapabot.interChunkDelayMs'],
    }),
    rows: read => [
      { label: 'Tunggu pesan beruntun', text: `${read('sapabot.bufferSeconds')} detik` },
      { label: 'Panjang jawaban', text: `Paling banyak ${read('sapabot.maxChunks')} pesan` },
      { label: 'Tindak lanjut otomatis', text: read('sapabot.followupEnabled') ? 'Menyala' : 'Mati' },
      { label: 'Saat tidak ada jawaban', text: `“${read('sapabot.fallbackMessage')}”` },
      { label: 'Memanggil tim Anda', text: String(read('sapabot.escalationKeywords')) || 'Tidak ada kata' },
    ],
  },
}

const isSecret = (state: SettingsMap[string]): state is SecretState => 'secret' in state
export const readerOf = (settings: SettingsMap): Read => key => {
  const state = settings[key]
  return state && (isSecret(state) ? state.configured : state.value)
}

const retiringWarnings = (read: Read) => {
  const provider = String(read('sapabot.aiProvider'))
  const baseUrl = String(read('sapabot.aiBaseUrl'))
  return {
    fast: retiringOpenAiModel(String(read('sapabot.aiModelFast')), provider, baseUrl, 'fast'),
    smart: retiringOpenAiModel(String(read('sapabot.aiModelSmart')), provider, baseUrl, 'smart'),
  }
}

/** What is set now, and the button that opens the form. Without `onEdit` it is only to be read. */
export function SectionCard({ id, read, onEdit, children }: { id: SectionId; read: Read; onEdit?: () => void; children?: ReactNode }) {
  const { title, description, icon: Icon, rows } = SECTIONS[id]
  const warnings = id === 'koneksi' && onEdit ? Object.entries(retiringWarnings(read)).filter(([, warning]) => warning !== null) : []
  return (
    <section aria-labelledby={`agen-${id}`} className="flex flex-col gap-4 rounded-lg border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-2.5">
          <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
          <div className="min-w-0">
            <h2 id={`agen-${id}`} className="text-sm font-semibold">{title}</h2>
            <p className="text-xs text-muted-foreground">{description}</p>
          </div>
        </div>
        {onEdit && <Button size="sm" variant="outline" onClick={onEdit} aria-label={`Ubah ${title}`}><Pencil className="mr-1.5 size-3.5" />Ubah</Button>}
      </div>
      <dl className="space-y-2 text-sm">
        {rows(read).map(({ label, text, missing }) => (
          <div key={label} className="flex gap-3">
            <dt className="w-32 shrink-0 text-muted-foreground sm:w-40">{label}</dt>
            <dd className={cn('line-clamp-2 min-w-0 flex-1 break-words', missing && 'text-warning')}>{text}</dd>
          </div>
        ))}
      </dl>
      {warnings.map(([tier, warning]) => (
        <p key={tier} role="alert" className="flex items-start gap-2 text-sm text-warning">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{warning!.message}</span>
        </p>
      ))}
      {children && <div className="mt-auto space-y-3 pt-1 text-xs text-muted-foreground">{children}</div>}
    </section>
  )
}

/** "Uji koneksi" with what the form holds, saved or not. Nothing of it is saved. */
export function TestConnection({ changes, onErrors }: { changes?: Record<string, unknown>; onErrors?: (errors: Record<string, string>) => void }) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ of: string; test: ConnectionTest } | null>(null)
  const asked = JSON.stringify(changes ?? {})
  const outcome = useRef<HTMLDivElement>(null)
  useEffect(() => { if (result) outcome.current?.scrollIntoView({ block: 'nearest' }) }, [result])
  // An answer about other input than what stands there now would mislead.
  const test = result?.of === asked ? result.test : null

  async function run() {
    setBusy(true)
    setResult(null)
    try {
      setResult({ of: asked, test: await request<ConnectionTest>('/api/admin/sapabot/ai/test', 'POST', { changes: changes ?? {} }) })
    } catch (error) {
      const errors = error instanceof RequestError && error.status === 422 ? (error.data as { errors?: Record<string, string> }).errors : undefined
      if (errors && onErrors) onErrors(errors)
      setResult({ of: asked, test: { ok: false, checks: [], error: errors ? 'Periksa isian yang bertanda.' : error instanceof Error ? error.message : 'Uji koneksi gagal.' } })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" size="sm" variant="outline" onClick={run} disabled={busy}>
        <PlugZap className="mr-1.5 size-4" />{busy ? 'Menguji…' : 'Uji koneksi'}
      </Button>
      <div ref={outcome} aria-live="polite" className="scroll-mb-6 space-y-1.5 text-sm text-foreground">
        {test?.error && <Outcome ok={false}>{test.error}</Outcome>}
        {test?.checks.map(({ name, ok, text }) => <Outcome key={name} ok={ok}><span className="font-medium">{name}:</span> {text}</Outcome>)}
      </div>
    </div>
  )
}

const Outcome = ({ ok, children }: { ok: boolean; children: ReactNode }) => (
  <p className="flex items-start gap-2">
    {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />}
    <span className="min-w-0 break-words">{children}</span>
  </p>
)

/** The form of one section. Mount it when it opens: what was typed goes with it. */
export function SectionSheet({ id, settings, onClose }: { id: SectionId; settings: SettingsMap; onClose: () => void }) {
  const { title, description, fields } = SECTIONS[id]
  /** Key → new value, or `null` for the default (a key: delete it). */
  const [edits, setEdits] = useState<Record<string, unknown>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [unfolded, setUnfolded] = useState<boolean | null>(null)
  const form = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()

  const stored = readerOf(settings)
  const read: Read = key => {
    if (!(key in edits)) return stored(key)
    const definition = definitionOf(key)
    return definition.type === 'secret' ? edits[key] !== null : edits[key] === null ? definition.default : edits[key]
  }
  const { main, advanced } = fields(read, stored)
  const shown = new Set<string>([...main, ...advanced])
  // What is typed into a field and then hidden by another choice is not meant any more. Deleting a key is.
  const changes = Object.fromEntries(Object.entries(edits).filter(([key, value]) => shown.has(key) || value === null))
  const dirty = Object.keys(changes).length > 0
  useUnsaved(dirty, busy)

  const problems = () => Object.fromEntries(Object.entries(changes).flatMap(([key, value]) => {
    const checked = value === null ? { ok: true as const } : validateSetting(definitionOf(key), value)
    return checked.ok ? [] : [[key, checked.error]]
  }))
  function show(found: Record<string, string>) {
    setErrors(found)
    requestAnimationFrame(() => form.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'center' }))
  }
  function change(key: Key, value: unknown) {
    setEdits(({ [key]: _, ...others }) => value === undefined ? others : { ...others, [key]: value })
    setErrors(({ [key]: _, ...others }) => others)
  }

  async function save() {
    if (!dirty) return onClose()
    const found = problems()
    if (Object.keys(found).length) return show(found)
    setBusy(true)
    try {
      await request('/api/admin/sapabot/agent/settings', 'PUT', { changes })
      settingsSaved()
      toast.success(`${title} disimpan.`, { action: { label: 'Coba di Uji Bot', onClick: () => navigate('/app/agent/uji') } })
      onClose()
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) show((error.data as { errors?: Record<string, string> }).errors ?? {})
      else toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')
    } finally {
      setBusy(false)
    }
  }

  const field = (key: Key) => {
    const definition = definitionOf(key)
    const state = settings[key]
    if (!state) return null
    const common = { key, id: `agen-${key.replace('.', '-')}`, error: errors[key] }
    if (definition.type === 'secret') {
      return isSecret(state) && <SecretField {...common} definition={definition} state={state} edit={edits[key] as string | null | undefined} onChange={edit => change(key, edit)} />
    }
    if (isSecret(state)) return null
    const value = read(key)
    const retiring = key === 'sapabot.aiModelFast' ? modelWarnings.fast : key === 'sapabot.aiModelSmart' ? modelWarnings.smart : null
    return (
      <div key={key} className="space-y-2">
        <SettingField {...common} definition={definition} state={state} value={value} edited={key in edits}
          isDefault={key in edits ? edits[key] === null || edits[key] === definition.default : state.isDefault}
          onChange={next => change(key, next === state.value ? undefined : next)} onReset={() => change(key, state.isDefault ? undefined : null)} />
        {retiring && <p role="alert" className="text-sm text-warning">{retiring.message}</p>}
      </div>
    )
  }

  const special = (key: Key) => {
    const definition = definitionOf(key)
    return definition.type === 'secret' ? Boolean(read(key)) : read(key) !== definition.default
  }
  const modelWarnings = id === 'koneksi' ? retiringWarnings(read) : { fast: null, smart: null }
  // A service of one's own needs its model's name, and a retiring saved model must be visible.
  const unfold = unfolded ?? (advanced.some(key => special(key) || errors[key]) || (id === 'koneksi' && (filled(read('sapabot.aiBaseUrl')) || Boolean(modelWarnings.fast || modelWarnings.smart))))
  const backupWithoutKey = id === 'koneksi' && read('sapabot.aiFallbackProvider') !== 'none' && !read('sapabot.aiFallbackApiKey')

  return (
    <FormSheet open onOpenChange={open => { if (!open) onClose() }} title={title} description={description} dirty={dirty} busy={busy} onSubmit={save}
      submitLabel={busy ? 'Menyimpan…' : 'Simpan'}>
      <div ref={form} className="space-y-6">
        {main.map(key => (
          <div key={key} className="space-y-2">
            {field(key)}
            {key === 'sapabot.aiFallbackProvider' && backupWithoutKey && <p className="text-sm text-warning">Penyedia cadangan baru bekerja setelah kuncinya diisi.</p>}
          </div>
        ))}
        {advanced.length > 0 && (
          <div className="rounded-md border">
            <button type="button" aria-expanded={unfold} onClick={() => setUnfolded(!unfold)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-medium">
              <ChevronRight className={cn('size-4 transition-transform', unfold && 'rotate-90')} />Lanjutan
            </button>
            {unfold && <div className="space-y-6 border-t p-3">{advanced.map(field)}</div>}
          </div>
        )}
        {id === 'koneksi' && (
          <div className="space-y-2 rounded-md border p-3">
            <p className="text-sm font-medium">Uji koneksi</p>
            <p className="text-sm text-muted-foreground">Memakai isian di atas, juga yang belum disimpan. Kunci Anda dipakai untuk satu pertanyaan sangat pendek per model.</p>
            <TestConnection changes={changes} onErrors={show} />
          </div>
        )}
      </div>
    </FormSheet>
  )
}

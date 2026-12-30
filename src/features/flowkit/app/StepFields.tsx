/** @jsxImportSource react */
import { Plus, Trash2 } from 'lucide-react'
import type { Step } from '@/features/flowkit/contract'
import { normalizeScheduleTimezone, WEEKDAY_LABELS } from '@/features/flowkit/schedule'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'

export type FilterRuleItem = { left: string; operator: string; right: string }

export const FILTER_OPERATORS = [
  { value: 'equals', label: 'Sama dengan (=)' },
  { value: 'notEquals', label: 'Tidak sama (≠)' },
  { value: 'contains', label: 'Mengandung teks' },
  { value: 'notContains', label: 'Tidak mengandung' },
  { value: 'startsWith', label: 'Diawali dengan' },
  { value: 'endsWith', label: 'Diakhiri dengan' },
  { value: 'gt', label: 'Lebih besar (>)' },
  { value: 'gte', label: 'Lebih besar / sama (≥)' },
  { value: 'lt', label: 'Lebih kecil (<)' },
  { value: 'lte', label: 'Lebih kecil / sama (≤)' },
  { value: 'exists', label: 'Ada / tidak kosong' },
  { value: 'isEmpty', label: 'Kosong' },
  { value: 'regex', label: 'Cocok regex' },
] as const

const UNARY_OPS = new Set(['exists', 'isEmpty'])

export function normalizeFilterRules(raw: unknown): FilterRuleItem[] {
  if (!Array.isArray(raw)) return []
  return raw.map(item => {
    const obj = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
    return {
      left: obj.left === undefined || obj.left === null ? '' : String(obj.left),
      operator: typeof obj.operator === 'string' ? obj.operator : 'equals',
      right: obj.right === undefined || obj.right === null ? '' : String(obj.right),
    }
  })
}

export function serializeFilterRules(rules: FilterRuleItem[]): Record<string, unknown>[] {
  return rules
    .filter(r => r.left.trim() !== '' || UNARY_OPS.has(r.operator))
    .map(r => {
      const rightRaw = r.right.trim()
      const rightVal =
        rightRaw !== '' && !rightRaw.includes('{{') && ['gt', 'gte', 'lt', 'lte'].includes(r.operator) && Number.isFinite(Number(rightRaw))
          ? Number(rightRaw)
          : r.right
      return UNARY_OPS.has(r.operator)
        ? { left: r.left, operator: r.operator }
        : { left: r.left, operator: r.operator, right: rightVal }
    })
}

export function FilterRulesEditor({
  rules,
  onChange,
  onFocusSlot,
}: {
  rules: FilterRuleItem[]
  onChange: (next: FilterRuleItem[]) => void
  onFocusSlot: (slotId: string) => void
}) {
  function update(index: number, patch: Partial<FilterRuleItem>) {
    onChange(rules.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  }

  return (
    <div className="space-y-2">
      {rules.length === 0 ? (
        <div className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          Belum ada kondisi. Tambahkan minimal satu aturan filter di bawah.
        </div>
      ) : (
        rules.map((rule, idx) => (
          <div key={idx} className="grid gap-2 rounded-md border bg-muted/20 p-2.5 sm:grid-cols-[1fr_165px_1fr_auto] sm:items-center">
            <Input
              aria-label={`Nilai kiri kondisi ${idx + 1}`}
              placeholder="{{trigger.body.status}}"
              className="font-mono text-xs"
              value={rule.left}
              onFocus={() => onFocusSlot(`filter:${idx}:left`)}
              onChange={e => update(idx, { left: e.target.value })}
            />
            <Select value={rule.operator} onValueChange={v => update(idx, { operator: v })}>
              <SelectTrigger className="text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {FILTER_OPERATORS.map(op => <SelectItem key={op.value} value={op.value}>{op.label}</SelectItem>)}
              </SelectContent>
            </Select>
            {UNARY_OPS.has(rule.operator) ? (
              <span className="px-2 text-xs text-muted-foreground italic">Tanpa nilai pembanding</span>
            ) : (
              <Input
                aria-label={`Nilai kanan kondisi ${idx + 1}`}
                placeholder="paid / 50000"
                className="font-mono text-xs"
                value={rule.right}
                onFocus={() => onFocusSlot(`filter:${idx}:right`)}
                onChange={e => update(idx, { right: e.target.value })}
              />
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-muted-foreground hover:text-destructive"
              aria-label={`Hapus kondisi ${idx + 1}`}
              onClick={() => onChange(rules.filter((_, i) => i !== idx))}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...rules, { left: '', operator: 'equals', right: '' }])}
      >
        <Plus className="size-3.5" />Tambah kondisi
      </Button>
    </div>
  )
}

export type KeyValuePair = { key: string; value: string }

export function normalizeKeyValue(raw: unknown): KeyValuePair[] {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return []
  return Object.entries(raw as Record<string, unknown>).map(([k, v]) => ({
    key: k,
    value: v === undefined || v === null ? '' : String(v),
  }))
}

export function serializeKeyValue(pairs: KeyValuePair[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const p of pairs) {
    const k = p.key.trim()
    if (k) out[k] = p.value
  }
  return out
}

export function KeyValueEditor({
  fieldKey,
  pairs,
  onChange,
  onFocusSlot,
}: {
  fieldKey: string
  pairs: KeyValuePair[]
  onChange: (next: KeyValuePair[]) => void
  onFocusSlot: (slotId: string) => void
}) {
  function update(index: number, patch: Partial<KeyValuePair>) {
    onChange(pairs.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }

  return (
    <div className="space-y-2">
      {pairs.map((pair, idx) => (
        <div key={idx} className="grid grid-cols-[1fr_1.3fr_auto] items-center gap-2">
          <Input
            aria-label={`Key ${fieldKey} ${idx + 1}`}
            placeholder="x-header-name"
            className="font-mono text-xs"
            value={pair.key}
            onChange={e => update(idx, { key: e.target.value })}
          />
          <Input
            aria-label={`Value ${fieldKey} ${idx + 1}`}
            placeholder="Nilai atau {{variabel}}"
            className="font-mono text-xs"
            value={pair.value}
            onFocus={() => onFocusSlot(`kv:${fieldKey}:${idx}`)}
            onChange={e => update(idx, { value: e.target.value })}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-muted-foreground hover:text-destructive"
            aria-label={`Hapus baris ${idx + 1}`}
            onClick={() => onChange(pairs.filter((_, i) => i !== idx))}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...pairs, { key: '', value: '' }])}
      >
        <Plus className="size-3.5" />Tambah baris
      </Button>
    </div>
  )
}

/** Produce a concise human-readable summary for a step card in the vertical pipeline. */
export function summarizeStep(step: Step): string {
  const p = step.parameters
  if (step.app_key === 'webhook' && step.action_key === 'catchRawWebhook') {
    const mode = p.workSynchronously ? 'Mode sinkron' : 'Mode async (antrean)'
    const verify = p.verifyMode && p.verifyMode !== 'none' ? ` • ${String(p.verifyMode)}` : ''
    return `${mode}${verify}`
  }
  if (step.app_key === 'webhook' && step.action_key === 'respondWith') {
    return `HTTP ${String(p.statusCode ?? 200)}`
  }
  if (step.app_key === 'scheduler') {
    if (step.action_key === 'everyNMinutes') return `Setiap ${String(p.minutes ?? 15)} menit`
    if (step.action_key === 'everyHour') return `Setiap jam menit :${String(p.minute ?? 0).padStart(2, '0')}`
    if (step.action_key === 'everyDay') {
      const tz = normalizeScheduleTimezone(p.timezone)
      return `Setiap hari ${String(p.hour ?? 0).padStart(2, '0')}:${String(p.minute ?? 0).padStart(2, '0')} ${tz}`
    }
    if (step.action_key === 'everyWeek') {
      const tz = normalizeScheduleTimezone(p.timezone)
      const dayIdx = Math.max(0, Math.min(6, Math.floor(Number(p.dayOfWeek ?? 1) || 0)))
      const day = WEEKDAY_LABELS[dayIdx] ?? 'Senin'
      return `Mingguan ${day} ${String(p.hour ?? 0).padStart(2, '0')}:${String(p.minute ?? 0).padStart(2, '0')} ${tz}`
    }
  }
  if (step.app_key === 'http') {
    const method = String(p.method ?? 'GET')
    const url = typeof p.url === 'string' && p.url.trim() ? p.url.trim() : '(URL belum diisi)'
    return `${method} ${url}`
  }
  if (step.app_key === 'filter') {
    const count = Array.isArray(p.rules) ? p.rules.length : 0
    const comb = p.combinator === 'or' ? 'OR' : 'AND'
    return count === 0 ? 'Belum ada kondisi' : `${count} kondisi (${comb})`
  }
  if (step.app_key === 'formatter') {
    const op = String(p.transform ?? p.operation ?? step.action_key)
    return `${step.action_key} → ${op}`
  }
  if (step.app_key === 'delay') {
    if (step.action_key === 'delayFor') {
      const unitMap: Record<string, string> = { seconds: 'detik', minutes: 'menit', hours: 'jam', days: 'hari' }
      return `Tunda ${String(p.amount ?? 5)} ${unitMap[String(p.unit ?? 'minutes')] ?? String(p.unit ?? 'menit')}`
    }
    return p.timestamp ? `Tunda sampai ${String(p.timestamp)}` : 'Tunda sampai waktu target'
  }
  if (step.app_key === 'datastore') {
    const k = typeof p.key === 'string' && p.key ? `“${p.key}”` : '(kunci belum diisi)'
    if (step.action_key === 'getValue') return `Baca ${k}`
    if (step.action_key === 'setValue') return `Simpan ${k}`
    return `Hapus ${k}`
  }
  if (step.app_key === 'telegram') {
    if (step.action_key === 'newMessage') return 'Webhook pesan masuk Telegram'
    return p.chatId ? `Ke chat ${String(p.chatId)}` : 'Chat ID belum diisi'
  }
  if (step.app_key === 'whatsapp') {
    if (step.action_key === 'incomingMessage') return 'Webhook pesan WhatsApp / GOWA'
    return p.to ? `Ke ${String(p.to)}` : 'Nomor tujuan belum diisi'
  }
  if (step.app_key === 'email') {
    return p.to ? `Ke ${String(p.to)}` : 'Tujuan email belum diisi'
  }
  if (step.app_key === 'sheets') {
    const tab = String(p.sheetName ?? 'Sheet1')
    return `${step.action_key} • tab ${tab}`
  }
  if (step.app_key === 'ai') {
    return p.model ? `Model ${String(p.model)}` : 'Model default koneksi'
  }
  if (step.app_key === 'rss') {
    return typeof p.feedUrl === 'string' && p.feedUrl ? p.feedUrl : 'URL feed belum diisi'
  }
  if (step.app_key === 'slack') {
    return p.channel ? `Channel ${String(p.channel)}` : 'Incoming Webhook Slack'
  }
  if (step.app_key === 'discord') {
    return 'Webhook Discord'
  }
  if (step.app_key === 'expression') {
    return typeof p.expression === 'string' && p.expression.trim() ? p.expression.trim() : 'Ekspresi belum diisi'
  }
  if (step.app_key === 'form') {
    const count = Array.isArray(p.fields) ? p.fields.length : 0
    return `${String(p.title ?? 'Formulir Publik')} • ${count} field`
  }
  return `${step.app_key}.${step.action_key}`
}

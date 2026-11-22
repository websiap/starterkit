/** @jsxImportSource react */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { displayAmount } from '@/features/donations/money'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import {
  ZAKAT_KIND_META, type FormConfig, type FormType, type ZakatKind,
} from '@/features/donations/form-meta'

// The donor-facing side of the eight donation form variants (the prototype's assets/forms.js), shared by the
// editor's preview and — later, with checkout — the public donation box. Amounts are integers in the campaign
// currency's stored unit; every total shown here is a preview: the server recomputes it (DESIGN §3).

/** Reads a typed money/count field as an integer of stored units: digits only, grouping refused by stripping. */
const digits = (value: string) => {
  const n = Number(value.replace(/\D+/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const rp = (n: number, currency: 'IDR' | 'MYR') => displayAmount(BigInt(Math.trunc(n)), currency)

const short = (n: number, currency: 'IDR' | 'MYR') =>
  n >= 1_000_000 ? `${n / 1_000_000} jt` : n >= 1000 ? `${n / 1000} rb` : rp(n, currency)

type State = Record<string, number | string | string[]>

function initialState(type: FormType, config: FormConfig): State {
  switch (type) {
    case 'preset-card': case 'preset-list': return { pick: 0, custom: 0 }
    case 'bebas': return { amount: config.kind === 'bebas' && config.suggest ? config.suggest : 0 }
    case 'paket': return { qty: 1 }
    case 'multi': return Object.fromEntries((config.kind === 'multi' ? config.items : []).map((_, i) => [`m${i}`, 0]))
    case 'qurban': return { animal: 0, qty: 1, names: [] }
    case 'zakat': return { kind: 'penghasilan', income: 0, debt: 0, grams: 0, harvest: 0, irrigation: 10 }
    case 'fitrah': return { qty: 1, names: [] }
  }
}

function compute(type: FormType, config: FormConfig, s: State, currency: 'IDR' | 'MYR'): { t: number; msg: string; rows?: [string, string][] } {
  const num = (k: string) => Number(s[k] ?? 0)
  switch (type) {
    case 'preset-card': case 'preset-list': {
      const t = num('custom') || num('pick')
      const c = config.kind === 'preset-card' || config.kind === 'preset-list' ? config : null
      const msg = num('custom') && c ? (!t ? '' : c.min && t < c.min ? `Minimal ${rp(c.min, currency)}.` : c.max && t > c.max ? `Maksimal ${rp(c.max, currency)}.` : '') : ''
      return { t, msg }
    }
    case 'bebas': {
      const c = config.kind === 'bebas' ? config : null
      const t = num('amount')
      const msg = c && t ? (c.min && t < c.min ? `Minimal ${rp(c.min, currency)}.` : c.max && t > c.max ? `Maksimal ${rp(c.max, currency)}.` : '') : ''
      return { t, msg }
    }
    case 'paket': {
      const c = config.kind === 'paket' ? config : null
      if (!c) return { t: 0, msg: '' }
      return { t: num('qty') * c.price, msg: c.max && num('qty') > c.max ? `Maksimal ${c.max} ${c.unit}.` : '' }
    }
    case 'multi': {
      const c = config.kind === 'multi' ? config : null
      if (!c) return { t: 0, msg: '' }
      return { t: c.items.reduce((sum, it, i) => sum + num(`m${i}`) * it.n, 0), msg: '' }
    }
    case 'qurban': {
      const c = config.kind === 'qurban' ? config : null
      const animal = c ? c.animals[num('animal')] ?? c.animals[0] : null
      return { t: animal ? num('qty') * animal.n : 0, msg: '' }
    }
    case 'fitrah': {
      const c = config.kind === 'fitrah' ? config : null
      if (!c) return { t: 0, msg: '' }
      return { t: num('qty') * c.price, msg: c.max && num('qty') > c.max ? `Maksimal ${c.max} jiwa.` : '' }
    }
    case 'zakat': {
      const c = config.kind === 'zakat' ? config : null
      if (!c) return { t: 0, msg: '' }
      const below = 'Di bawah nisab: zakat Rp 0. Anda tetap bisa berinfak.'
      const kind = (s.kind as ZakatKind) in ZAKAT_KIND_META ? (s.kind as ZakatKind) : 'penghasilan'
      if (kind === 'pertanian') {
        const zakat = num('harvest') >= 653 ? Math.round(num('harvest') * c.grain * num('irrigation') / 100) : 0
        return { t: zakat, msg: zakat ? '' : below, rows: [['Nilai panen', rp(num('harvest') * c.grain, currency)], ['Nisab', '653 kg gabah'], [`Zakat ${num('irrigation')}%`, rp(zakat, currency)]] }
      }
      if (kind === 'emas') {
        const zakat = num('grams') >= 85 ? Math.round(num('grams') * c.gold * 0.025) : 0
        return { t: zakat, msg: zakat ? '' : below, rows: [['Nilai emas', rp(num('grams') * c.gold, currency)], ['Nisab', '85 g emas'], ['Zakat 2,5%', rp(zakat, currency)]] }
      }
      const base = Math.max(0, num('income') - num('debt'))
      const nisab = kind === 'penghasilan' ? Math.round(85 * c.gold / 12) : 85 * c.gold
      const zakat = base >= nisab ? Math.round(base * 0.025) : 0
      return { t: zakat, msg: zakat ? '' : below, rows: [['Harta bersih', rp(base, currency)], [`Nisab ${kind === 'penghasilan' ? 'bulanan (85 g emas ÷ 12)' : 'tahunan (85 g emas)'}`, rp(nisab, currency)], ['Zakat 2,5%', rp(zakat, currency)]] }
    }
  }
}

const stepper = (key: string, value: number, min: number, set: (k: string, v: number) => void, label: string) =>
  <div className="inline-flex items-center gap-1 rounded-md border">
    <button type="button" className="size-8 inline-flex items-center justify-center rounded-md hover:bg-accent" aria-label={`Kurangi ${label}`}
      onClick={() => set(key, Math.max(min, value - 1))}><Minus className="size-4" /></button>
    <span className="w-8 text-center text-sm font-medium tabular-nums">{value}</span>
    <button type="button" className="size-8 inline-flex items-center justify-center rounded-md hover:bg-accent" aria-label={`Tambah ${label}`}
      onClick={() => set(key, value + 1)}><Plus className="size-4" /></button>
  </div>

const choiceClass = (on: boolean) => `rounded-lg border p-3 text-left text-sm hover:bg-accent ${on ? 'border-primary bg-primary/5 ring-1 ring-primary' : ''}`

/**
 * Renders the donor-facing part of one form variant and keeps `onTotal` current with the previewed total and any
 * range message. Purely a preview: nothing here submits (DESIGN §9's safe non-submitting previews).
 */
export function FormView({ type, config, currency, onTotal }: {
  type: FormType
  config: FormConfig
  currency: 'IDR' | 'MYR'
  onTotal?: (total: number, error: string) => void
}) {
  const [state, setState] = useState<State>(() => initialState(type, config))
  useEffect(() => { setState(initialState(type, config)) }, [type, config]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (key: string, value: number | string | string[]) => setState(s => ({ ...s, [key]: value }))
  const setNum = (key: string, value: number) => setState(s => ({ ...s, [key]: value }))
  const num = (key: string) => Number(state[key] ?? 0)
  const names = (state.names as string[]) ?? []
  const setName = (i: number, value: string) => setState(s => { const n = [...((s.names as string[]) ?? [])]; n[i] = value; return { ...s, names: n } })
  const result = useMemo(() => compute(type, config, state, currency), [type, config, state, currency])
  useEffect(() => { onTotal?.(result.t, result.msg) }, [result, onTotal])

  const moneyInput = (key: string, value: number, label: string, placeholder = 'Rp') =>
    <Input inputMode="numeric" className="tabular-nums" aria-label={label} placeholder={placeholder} value={value ? rp(value, currency) : ''}
      onChange={e => setNum(key, digits(e.target.value))} />

  let body: ReactNode
  switch (type) {
    case 'preset-card': {
      const c = config.kind === 'preset-card' ? config : null
      body = c && <>
        <div className="grid grid-cols-3 gap-2">
          {c.amounts.filter(a => a.n).map(a =>
            <button key={a.n} type="button" onClick={() => { setNum('pick', a.n); setNum('custom', 0) }}
              className={`${choiceClass(!(num('custom') > 0) && num('pick') === a.n)} flex flex-col items-center font-medium tabular-nums`}>
              {short(a.n, currency)}{a.pop && <span className="mt-1 rounded-full bg-secondary px-1.5 text-[10px] font-medium text-secondary-foreground">Sering dipilih</span>}
            </button>)}
        </div>
        {c.other && <div className="space-y-2"><Label>Nominal lain</Label>{moneyInput('custom', num('custom'), 'Nominal lain')}</div>}
      </>
      break
    }
    case 'preset-list': {
      const c = config.kind === 'preset-list' ? config : null
      body = c && <>
        <div className="space-y-2">
          {c.amounts.filter(a => a.n).map(a =>
            <button key={a.n} type="button" onClick={() => { setNum('pick', a.n); setNum('custom', 0) }}
              className={`${choiceClass(!(num('custom') > 0) && num('pick') === a.n)} flex w-full items-center justify-between gap-3`}>
              <span>{a.l}{a.pop && <span className="ml-1 rounded-full bg-secondary px-1.5 text-[10px] font-medium text-secondary-foreground">Sering dipilih</span>}</span>
              <span className="font-medium tabular-nums">{rp(a.n, currency)}</span>
            </button>)}
        </div>
        {c.other && <div className="space-y-2"><Label>Nominal lain</Label>{moneyInput('custom', num('custom'), 'Nominal lain')}</div>}
      </>
      break
    }
    case 'bebas': {
      const c = config.kind === 'bebas' ? config : null
      body = c && <div className="space-y-2">
        <Label>Nominal donasi</Label>
        <Input className="h-11 text-lg tabular-nums" inputMode="numeric" aria-label="Nominal donasi" value={num('amount') ? rp(num('amount'), currency) : ''}
          onChange={e => setNum('amount', digits(e.target.value))} />
        <p className="text-xs text-muted-foreground">Minimal {rp(c.min ?? 0, currency)}, maksimal {rp(c.max ?? 0, currency)}.</p>
      </div>
      break
    }
    case 'paket': {
      const c = config.kind === 'paket' ? config : null
      body = c && <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
        <div><p className="font-medium">{c.name}</p><p className="text-sm text-muted-foreground">{rp(c.price, currency)} / {c.unit}</p></div>
        {stepper('qty', num('qty'), 1, setNum, 'jumlah')}
      </div>
      break
    }
    case 'multi': {
      const c = config.kind === 'multi' ? config : null
      body = c && <div className="space-y-2">
        {c.items.map((it, i) => <div key={i} className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div className="min-w-0"><p className="truncate font-medium">{it.l}</p><p className="text-sm text-muted-foreground">{rp(it.n, currency)}</p></div>
          {stepper(`m${i}`, num(`m${i}`), 0, setNum, it.l)}
        </div>)}
      </div>
      break
    }
    case 'qurban': {
      const c = config.kind === 'qurban' ? config : null
      const animal = c ? c.animals[num('animal')] ?? c.animals[0] : null
      body = c && animal && <>
        <div className="grid grid-cols-2 gap-2">
          {c.animals.map((x, i) => <button key={i} type="button" onClick={() => setNum('animal', i)} className={choiceClass(num('animal') === i)}>
            <span className="block font-medium">{x.l}{x.share === '1' ? '' : ` (${x.share})`}</span>
            <span className="block text-muted-foreground">{rp(x.n, currency)} / {x.share === '1' ? 'ekor' : 'bagian'}</span>
          </button>)}
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium">Jumlah {animal.share === '1' ? 'ekor' : 'bagian'}</span>
          {stepper('qty', num('qty'), 1, setNum, 'jumlah')}
        </div>
        <div className="space-y-2"><Label>Atas nama (pequrban)</Label>
          {Array.from({ length: num('qty') }, (_, i) => <Input key={i} value={names[i] ?? ''} onChange={e => setName(i, e.target.value)} placeholder={`Nama pequrban ${i + 1}`} aria-label={`Nama pequrban ${i + 1}`} />)}
        </div>
      </>
      break
    }
    case 'zakat': {
      const c = config.kind === 'zakat' ? config : null
      const kinds: ZakatKind[] = c && c.kinds.length ? c.kinds : ['penghasilan']
      const kind = kinds.includes(state.kind as ZakatKind) ? state.kind as ZakatKind : kinds[0]
      body = c && <>
        {kinds.length > 1 && <div className="flex flex-wrap gap-1.5">
          {kinds.map(x => <button key={x} type="button" onClick={() => set('kind', x)}
            className={`rounded-full border px-3 py-1 text-sm ${kind === x ? 'border-primary bg-primary/5 font-medium text-primary' : 'hover:bg-accent'}`}>{ZAKAT_KIND_META[x].label}</button>)}
        </div>}
        {kind === 'pertanian' ? <div className="space-y-2">
          <Label>Hasil panen (kg gabah)</Label>{moneyInput('harvest', num('harvest'), 'Hasil panen (kg gabah)')}
          <Label>Pengairan</Label>
          <select className="input h-9 w-full rounded-md border bg-transparent px-3 text-sm" aria-label="Pengairan" value={num('irrigation')} onChange={e => setNum('irrigation', Number(e.target.value))}>
            <option value="10">Tadah hujan (10%)</option><option value="5">Irigasi berbiaya (5%)</option>
          </select>
        </div>
        : kind === 'emas' ? <div className="space-y-2"><Label>Emas tersimpan setahun (gram)</Label>{moneyInput('grams', num('grams'), 'Emas tersimpan setahun (gram)')}</div>
        : <div className="space-y-2">
          <Label>{ZAKAT_KIND_META[kind].a}</Label>
          {moneyInput('income', num('income'), ZAKAT_KIND_META[kind].a!)}
          <Label>{ZAKAT_KIND_META[kind].b}</Label>
          {moneyInput('debt', num('debt'), ZAKAT_KIND_META[kind].b!)}
        </div>}
      </>
      break
    }
    case 'fitrah': {
      const c = config.kind === 'fitrah' ? config : null
      body = c && <>
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          <div><p className="font-medium">Jumlah jiwa</p><p className="text-sm text-muted-foreground">{rp(c.price, currency)} / jiwa</p></div>
          {stepper('qty', num('qty'), 1, setNum, 'jiwa')}
        </div>
        <div className="space-y-2"><Label>Nama yang ditunaikan</Label>
          {Array.from({ length: num('qty') }, (_, i) => <Input key={i} value={names[i] ?? ''} onChange={e => setName(i, e.target.value)} placeholder={`Nama ${i + 1}`} aria-label={`Nama ${i + 1}`} />)}
        </div>
      </>
      break
    }
  }

  return <div className="space-y-4">
    {body}
    <div className="flex items-center justify-between gap-3 border-t pt-3">
      <span className="text-sm text-muted-foreground">Total donasi</span>
      <span className="text-lg font-semibold tabular-nums">{result.t ? rp(result.t, currency) : '—'}</span>
    </div>
    {result.msg && <p className="text-sm text-destructive">{result.msg}</p>}
    {result.rows && <div className="divide-y rounded-lg border px-3">
      {result.rows.map(([k, v]) => <div key={k} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="text-muted-foreground">{k}</span><span className="font-medium tabular-nums">{v}</span></div>)}
    </div>}
  </div>
}

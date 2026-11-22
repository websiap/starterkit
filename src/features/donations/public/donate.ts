// The public donation box (the prototype's pub-kampanye.html aside, its assets/forms.js donor side). A client entry
// on the campaign page: it renders the campaign's current form variant, computes the total with the same exact
// arithmetic the server charges by (form-meta's computeVariant), and — with checkout (phase 3) — submits it.
// The variant, donor fields and texts arrive as JSON in #donate-config; nothing here is authoritative.
import {
  applyFormula, belowNisabMessage, computeVariant, ZAKAT_KIND_META, ZAKAT_KINDS,
  type FormSpec, type VariantAnswer, type ZakatKind,
} from '@/features/donations/form-meta'
import { displayAmount } from '@/features/donations/money'

type BoxData = { slug: string; currency: 'IDR' | 'MYR'; form: FormSpec; closed: boolean }

const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Reads a typed money/count field as an integer of stored units: digits only, grouping refused by stripping. */
const digits = (value: string) => {
  const n = Number(value.replace(/\D+/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const state: Record<string, number | string | string[]> = {}

const num = (key: string) => Number(state[key] ?? 0)
const setNum = (key: string, value: number) => { state[key] = value }

const names = () => ((state.names as string[]) ?? []).map(n => String(n ?? ''))
const setName = (i: number, value: string) => { const list = names(); list[i] = value; state.names = list }

function initialState(form: FormSpec) {
  switch (form.type) {
    case 'preset-card': case 'preset-list': return { pick: 0, custom: 0 }
    case 'bebas': return { amount: form.config.kind === 'bebas' && form.config.suggest ? form.config.suggest : 0 }
    case 'paket': return { qty: 1 }
    case 'multi': return Object.fromEntries((form.config.kind === 'multi' ? form.config.items : []).map((_, i) => [`m${i}`, 0]))
    case 'qurban': return { animal: 0, qty: 1, names: [] }
    case 'zakat': return { kind: 'penghasilan', income: 0, debt: 0, grams: 0, harvest: 0, irrigation: 10 }
    case 'fitrah': return { qty: 1, names: [] }
  }
}

/** The interactive state as the variant answer the server would receive. */
function answerOf(form: FormSpec): VariantAnswer {
  switch (form.type) {
    case 'preset-card': case 'preset-list': {
      const custom = num('custom')
      return { t: 'preset', preset: custom ? null : num('pick') || null, custom: custom ? String(custom) : '' }
    }
    case 'bebas': return { t: 'bebas', amount: num('amount') ? String(num('amount')) : '' }
    case 'paket': return { t: 'paket', qty: num('qty') }
    case 'multi': return { t: 'multi', qtys: (form.config.kind === 'multi' ? form.config.items : []).map((_, i) => num(`m${i}`)) }
    case 'qurban': return { t: 'qurban', animal: num('animal'), qty: num('qty'), names: names() }
    case 'zakat': return {
      t: 'zakat', kind: (state.kind as ZakatKind) in ZAKAT_KIND_META ? state.kind as ZakatKind : 'penghasilan',
      income: String(num('income')), debt: String(num('debt')), grams: num('grams'), harvest: num('harvest'), irrigation: num('irrigation'),
    }
    case 'fitrah': return { t: 'fitrah', qty: num('qty'), names: names() }
  }
}

const stepper = (key: string, value: number, min: number, label: string, currency: 'IDR' | 'MYR') =>
  `<span class="donate-stepper">` +
  `<button type="button" data-step="${key}" data-by="-1" data-min="${min}" aria-label="Kurangi ${esc(label)}">${ICONS.minus}</button>` +
  `<span class="donate-stepper-n">${value}</span>` +
  `<button type="button" data-step="${key}" data-by="1" aria-label="Tambah ${esc(label)}">${ICONS.plus}</button></span>`

const choice = (on: boolean) => `donate-choice${on ? ' is-on' : ''}`

const ICONS = {
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>',
}

/** One variant's donor-side body, as the prototype's forms.js draws it. */
function variantBody(form: FormSpec, currency: 'IDR' | 'MYR'): string {
  const rp = (n: number) => displayAmount(BigInt(Math.trunc(n)), currency)
  const short = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000} jt` : n >= 1000 ? `${n / 1000} rb` : rp(n))
  const pop = (on: boolean) => on ? '<span class="donate-pop">Sering dipilih</span>' : ''
  const money = (key: string, value: number, label: string) =>
    `<label class="donate-label" for="dv-${key}">${esc(label)}</label>` +
    `<input class="donate-input donate-money" id="dv-${key}" inputmode="numeric" data-in="${key}" value="${value ? rp(value) : ''}">`
  switch (form.type) {
    case 'preset-card': {
      const c = form.config.kind === 'preset-card' ? form.config : null
      if (!c) return ''
      return `<div class="donate-grid3">${c.amounts.filter(a => a.n).map(a =>
        `<button type="button" data-pick="${a.n}" class="${choice(!(num('custom') > 0) && num('pick') === a.n)}"><b>${short(a.n)}</b>${pop(a.pop)}</button>`).join('')}</div>` +
        (c.other ? `<div class="donate-field"><label class="donate-label" for="dv-custom">Nominal lain</label><input class="donate-input donate-money" id="dv-custom" inputmode="numeric" data-in="custom" value="${num('custom') ? rp(num('custom')) : ''}"></div>` : '')
    }
    case 'preset-list': {
      const c = form.config.kind === 'preset-list' ? form.config : null
      if (!c) return ''
      return `<div class="donate-list">${c.amounts.filter(a => a.n).map(a =>
        `<button type="button" data-pick="${a.n}" class="${choice(!(num('custom') > 0) && num('pick') === a.n)}"><span>${esc(a.l)}${a.pop ? ' ' + pop(true) : ''}</span><b>${rp(a.n)}</b></button>`).join('')}</div>` +
        (c.other ? `<div class="donate-field"><label class="donate-label" for="dv-custom">Nominal lain</label><input class="donate-input donate-money" id="dv-custom" inputmode="numeric" data-in="custom" value="${num('custom') ? rp(num('custom')) : ''}"></div>` : '')
    }
    case 'bebas': {
      const c = form.config.kind === 'bebas' ? form.config : null
      if (!c) return ''
      return `<div class="donate-field"><label class="donate-label" for="dv-amount">Nominal donasi</label>` +
        `<input class="donate-input donate-money donate-big" id="dv-amount" inputmode="numeric" data-in="amount" value="${num('amount') ? rp(num('amount')) : ''}">` +
        `<p class="donate-hint">Minimal ${rp(c.min ?? 0)}, maksimal ${rp(c.max ?? 0)}.</p></div>`
    }
    case 'paket': {
      const c = form.config.kind === 'paket' ? form.config : null
      if (!c) return ''
      return `<div class="donate-row"><span><b>${esc(c.name)}</b><small>${rp(c.price)} / ${esc(c.unit)}</small></span>${stepper('qty', num('qty'), 1, 'jumlah', currency)}</div>`
    }
    case 'multi': {
      const c = form.config.kind === 'multi' ? form.config : null
      if (!c) return ''
      return `<div class="donate-list">${c.items.map((it, i) =>
        `<div class="donate-row"><span><b>${esc(it.l)}</b><small>${rp(it.n)}</small></span>${stepper(`m${i}`, num(`m${i}`), 0, it.l, currency)}</div>`).join('')}</div>`
    }
    case 'qurban': {
      const c = form.config.kind === 'qurban' ? form.config : null
      const animal = c ? c.animals[num('animal')] ?? c.animals[0] : null
      if (!c || !animal) return ''
      const unit = animal.share === '1' ? 'ekor' : 'bagian'
      return `<div class="donate-grid2">${c.animals.map((x, i) =>
        `<button type="button" data-animal="${i}" class="${choice(num('animal') === i)}"><b>${esc(x.l)}${x.share === '1' ? '' : ` (${x.share})`}</b><small>${rp(x.n)} / ${unit}</small></button>`).join('')}</div>` +
        `<div class="donate-row"><span><b>Jumlah ${unit}</b></span>${stepper('qty', num('qty'), 1, 'jumlah', currency)}</div>` +
        `<div class="donate-field"><span class="donate-label">Atas nama (pequrban)</span>${Array.from({ length: num('qty') }, (_, i) =>
          `<input class="donate-input" data-name="${i}" placeholder="Nama pequrban ${i + 1}" aria-label="Nama pequrban ${i + 1}" value="${esc(names()[i] ?? '')}">`).join('')}</div>`
    }
    case 'zakat': {
      const c = form.config.kind === 'zakat' ? form.config : null
      if (!c) return ''
      const kinds: ZakatKind[] = c.kinds.length ? c.kinds : ['penghasilan']
      if (!kinds.includes(state.kind as ZakatKind)) state.kind = kinds[0]
      const kind = state.kind as ZakatKind
      const meta = ZAKAT_KIND_META[kind]
      const tabs = kinds.length > 1 ? `<div class="donate-pills">${kinds.map(x =>
        `<button type="button" data-kind="${x}" class="${kind === x ? 'is-on' : ''}">${ZAKAT_KIND_META[x].label}</button>`).join('')}</div>` : ''
      const fields = kind === 'pertanian'
        ? money('harvest', num('harvest'), 'Hasil panen (kg gabah)') +
          `<label class="donate-label" for="dv-irrigation">Pengairan</label><select class="donate-input" id="dv-irrigation" data-in="irrigation">` +
          `<option value="10"${num('irrigation') === 10 ? ' selected' : ''}>Tadah hujan (10%)</option><option value="5"${num('irrigation') === 5 ? ' selected' : ''}>Irigasi berbiaya (5%)</option></select>`
        : kind === 'emas'
          ? money('grams', num('grams'), 'Emas tersimpan setahun (gram)')
          : money('income', num('income'), meta.a ?? 'Harta') + money('debt', num('debt'), meta.b ?? 'Kewajiban')
      return `${tabs}<div class="donate-field">${fields}</div><div class="donate-breakdown" data-rows hidden></div>`
    }
    case 'fitrah': {
      const c = form.config.kind === 'fitrah' ? form.config : null
      if (!c) return ''
      return `<div class="donate-row"><span><b>Jumlah jiwa</b><small>${rp(c.price)} / jiwa</small></span>${stepper('qty', num('qty'), 1, 'jiwa', currency)}</div>` +
        `<div class="donate-field"><span class="donate-label">Nama yang ditunaikan</span>${Array.from({ length: num('qty') }, (_, i) =>
          `<input class="donate-input" data-name="${i}" placeholder="Nama ${i + 1}" aria-label="Nama ${i + 1}" value="${esc(names()[i] ?? '')}">`).join('')}</div>`
    }
  }
}

function mount(root: HTMLElement, data: BoxData) {
  const { form, currency } = data
  const rp = (units: bigint) => displayAmount(units, currency)
  Object.assign(state, initialState(form))

  const render = () => {
    root.querySelector('[data-variant]')!.innerHTML = variantBody(form, currency)
    update()
  }

  const update = () => {
    const result = computeVariant(form.config, answerOf(form), currency)
    const total = result.ok && !result.belowNisab ? result.total : 0n
    // The form's total formula (INVENTORY 3.11): exact, over the variant total and the `angka` answers. Until the
    // donor fields arrive (phase 3's next slice) only `total` itself is available; a formula naming a missing answer
    // simply hides the row.
    const answers: Record<string, bigint> = {}
    const final = total > 0n ? applyFormula(form.formula, total, answers) : total
    const shown = typeof final === 'bigint' && final > 0n ? final : 0n
    root.querySelector<HTMLElement>('[data-total]')!.textContent = shown > 0n ? rp(shown) : '—'
    const message = !result.ok ? result.error : result.belowNisab ? belowNisabMessage(currency) : ''
    const msg = root.querySelector<HTMLElement>('[data-msg]')!
    msg.textContent = message
    msg.hidden = !message
    const rows = result.ok ? result.rows : []
    const breakdown = root.querySelector<HTMLElement>('[data-rows]')!
    breakdown.innerHTML = rows.map(row => `<div class="donate-kv"><span>${esc(row.label)}</span><b>${esc(row.value)}</b></div>`).join('')
    breakdown.hidden = rows.length === 0
  }

  root.addEventListener('click', event => {
    const target = (event.target as HTMLElement).closest('button')
    if (!target) return
    if (target.dataset.pick) { setNum('pick', Number(target.dataset.pick)); setNum('custom', 0); render() }
    else if (target.dataset.step) {
      const key = target.dataset.step
      setNum(key, Math.max(Number(target.dataset.min ?? 0), num(key) + Number(target.dataset.by)))
      render()
    } else if (target.dataset.animal) { setNum('animal', Number(target.dataset.animal)); render() }
    else if (target.dataset.kind) { state.kind = target.dataset.kind; render() }
  })
  root.addEventListener('input', event => {
    const input = event.target as HTMLInputElement
    if (input.dataset.name !== undefined) { setName(Number(input.dataset.name), input.value); return }
    const key = input.dataset.in
    if (!key) return
    if (key === 'irrigation') { setNum(key, Number(input.value)); update(); return }
    if (key === 'harvest' || key === 'grams') { setNum(key, digits(input.value)); input.value = String(num(key)); update(); return }
    setNum(key, digits(input.value))
    input.value = num(key) ? displayAmount(BigInt(num(key)), currency) : ''
    update()
  })
  root.addEventListener('change', event => {
    const select = event.target as HTMLSelectElement
    if (select.dataset.in === 'irrigation') { setNum('irrigation', Number(select.value)); update() }
  })
  render()
}

const boot = () => {
  const root = document.getElementById('donate-box')
  const config = document.getElementById('donate-config')
  if (!root || !config) return
  let data: BoxData
  try { data = JSON.parse(config.textContent!) as BoxData } catch { return }
  if (data.closed) { root.closest('.donate-aside')?.remove(); return }
  root.innerHTML = `
    <div class="donate-step"><span class="donate-step-n">1</span><span class="donate-step-t">Nominal</span></div>
    <div data-variant class="donate-variant"></div>
    <div class="donate-total"><span>Total donasi</span><b data-total>—</b></div>
    <p class="donate-msg" data-msg hidden></p>`
  mount(root, data)
  // The mobile CTA hides while the box itself is on screen (the prototype's IntersectionObserver).
  const cta = document.getElementById('donate-cta')
  if (cta && 'IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { cta.hidden = !!entry?.isIntersecting }).observe(root.closest('.donate-aside') ?? root)
  }
}

boot()

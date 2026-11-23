// The public donation box (the prototype's pub-kampanye.html aside, its assets/forms.js donor side). A client entry
// on the campaign page: it renders the campaign's current form variant, computes the total with the same exact
// arithmetic the server charges by (form-meta's computeVariant), and — with checkout (phase 3) — submits it.
// The variant, donor fields and texts arrive as JSON in #donate-config; nothing here is authoritative.
//
// The box walks the donor through steps, one screen each: the amount, then the bank to transfer to (only when the
// institution has more than one), then the donor's details with a summary of what was chosen. On narrow screens the
// box is a full-screen sheet opened by the page's "Donasi sekarang" buttons through the `#donate` hash, so the phone's
// back button closes it; on wide screens it stays beside the story.
import {
  angkaAnswers, applyFormula, belowNisabMessage, computeVariant, fieldKey, ZAKAT_KIND_META, ZAKAT_KINDS,
  type FormSpec, type VariantAnswer, type ZakatKind,
} from '@/features/donations/form-meta'
import { displayAmount, displayDecimal, type Currency } from '@/features/donations/money'
import { mountTurnstile, resetTurnstile } from './turnstile-widget'

type BoxData = { id: number; slug: string; currency: 'IDR' | 'MYR'; form: FormSpec; closed: boolean; banks: { id: number; label: string; number: string; holder: string }[]; turnstileSiteKey?: string }

type CheckoutResponse = { donation: { invoice: string; currency: Currency; payable: string; uniqueCode: number | null; bank: { label: string; number: string; holder: string } | null }; token: string }

/** The donor side the box collects (step 2), already shaped like the checkout's `DonationDonor`. */
export type BoxDonor = { salutation: string; name: string; whatsapp: string; email: string; anonim: boolean; prayer: string; answers: Record<string, string> }

const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** Reads a typed money/count field as an integer of stored units: digits only, grouping refused by stripping. */
const digits = (value: string) => {
  const n = Number(value.replace(/\D+/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

const state: Record<string, number | string | string[] | boolean> = {}
let donor: BoxDonor = { salutation: '', name: '', whatsapp: '', email: '', anonim: false, prayer: '', answers: {} }

const num = (key: string) => Number(state[key] ?? 0)
const setNum = (key: string, value: number) => { state[key] = value }

const names = () => ((state.names as string[]) ?? []).map(n => String(n ?? ''))
const setName = (i: number, value: string) => { const list = names(); list[i] = value; state.names = list }

function initialState(form: FormSpec) {
  donor = { salutation: '', name: '', whatsapp: '', email: '', anonim: false, prayer: '', answers: {} }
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

/** A typed number as the box shows it back: money with its currency, kilograms and grams as plain grouped digits. */
const PLAIN_KEYS = new Set(['grams', 'harvest'])
const shownIn = (key: string, value: number, currency: 'IDR' | 'MYR') =>
  !value ? '' : PLAIN_KEYS.has(key) ? value.toLocaleString('id-ID') : displayAmount(BigInt(Math.trunc(value)), currency)

const choice = (on: boolean) => `donate-choice${on ? ' is-on' : ''}`

const ICONS = {
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>',
}

/** One variant's donor-side body, as the prototype's forms.js draws it. */
function variantBody(form: FormSpec, currency: 'IDR' | 'MYR'): string {
  const rp = (n: number) => displayAmount(BigInt(Math.trunc(n)), currency)
  const pop = (on: boolean) => on ? '<span class="donate-pop">Sering dipilih</span>' : ''
  const money = (key: string, value: number, label: string) =>
    `<label class="donate-label" for="dv-${key}">${esc(label)}</label>` +
    `<input class="donate-input donate-money" id="dv-${key}" inputmode="numeric" data-in="${key}" value="${shownIn(key, value, currency)}">`
  switch (form.type) {
    case 'preset-card': {
      const c = form.config.kind === 'preset-card' ? form.config : null
      if (!c) return ''
      return `<div class="donate-grid3">${c.amounts.filter(a => a.n).map(a =>
        `<button type="button" data-pick="${a.n}" class="${choice(!(num('custom') > 0) && num('pick') === a.n)}"><b>${rp(a.n)}</b>${pop(a.pop)}</button>`).join('')}</div>` +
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

/** Step 2's donor fields, as the prototype's pub-kampanye.html draws them, plus the form's custom fields. */
function donorBody(form: FormSpec, data: BoxData): string {
  const d = donor
  const field = (id: string, label: string, inner: string, hint = '') =>
    `<div class="donate-field"><label class="donate-label" for="${id}">${esc(label)}</label>${inner}${hint ? `<p class="donate-hint">${esc(hint)}</p>` : ''}</div>`
  const custom = form.fields.map(f => {
    const key = fieldKey(f.label)
    const value = d.answers[key] ?? ''
    if (f.type === 'pilihan') {
      return field(`df-${key}`, f.label + (f.req ? '' : ' (opsional)'),
        `<select class="donate-input" id="df-${key}" data-answer="${key}">` +
        `<option value="">Pilih${f.req ? '' : ' (boleh kosong)'}</option>` +
        f.options.map(o => `<option${value === o ? ' selected' : ''}>${esc(o)}</option>`).join('') + '</select>')
    }
    if (f.type === 'angka') {
      return field(`df-${key}`, f.label + (f.req ? '' : ' (opsional)'),
        `<input class="donate-input" id="df-${key}" inputmode="numeric" data-answer="${key}" value="${esc(value)}">`)
    }
    return field(`df-${key}`, f.label + (f.req ? '' : ' (opsional)'),
      `<input class="donate-input" id="df-${key}" data-answer="${key}" maxlength="200" value="${esc(value)}">`)
  }).join('')
  const optional =
    (form.donor.anonim
      ? `<label class="donate-check"><input type="checkbox" data-donor="anonim"${d.anonim ? ' checked' : ''}>` +
        `Sembunyikan nama saya (${esc(form.donor.anonimLabel || 'Hamba Allah')})</label>`
      : '') +
    (form.donor.doa
      ? field('dv-prayer', 'Doa (opsional, tampil publik)',
        `<textarea class="donate-input donate-area" id="dv-prayer" maxlength="280" data-donor="prayer">${esc(d.prayer)}</textarea>`)
      : '')
  const salutations = form.donor.sapaanOptions.split(',').map(o => o.trim()).filter(Boolean)
  return `<div class="donate-row donate-contact">` +
      (form.donor.sapaan
        ? `<span class="donate-field"><label class="donate-label" for="dv-sal">Sapaan</label><select class="donate-input" id="dv-sal" data-donor="salutation">` +
          salutations.map(s => `<option${d.salutation === s ? ' selected' : ''}>${esc(s)}</option>`).join('') + '</select></span>'
        : '') +
      `<span class="donate-field"><label class="donate-label" for="dv-name">Nama</label>` +
      `<input class="donate-input" id="dv-name" autocomplete="name" maxlength="120" data-donor="name" value="${esc(d.name)}"></span></div>` +
    field('dv-wa', 'Nomor WhatsApp',
      `<input class="donate-input" id="dv-wa" inputmode="tel" autocomplete="tel" placeholder="08xx" data-donor="whatsapp" value="${esc(d.whatsapp)}">`,
      'Untuk konfirmasi pembayaran dari tim kami.') +
    (form.donor.email
      ? field('dv-email', 'Email (opsional)', `<input class="donate-input" id="dv-email" type="email" autocomplete="email" maxlength="254" data-donor="email" value="${esc(d.email)}">`)
      : '') + optional + custom
}

function mount(root: HTMLElement, data: BoxData) {
  const { form, currency } = data
  const rp = (units: bigint) => displayAmount(units, currency)
  Object.assign(state, initialState(form))
  // The variant's refusals only speak once the donor touched the form; an untouched box shows a dash, not an error.
  let touched = false

  const render = () => {
    root.querySelector('[data-variant]')!.innerHTML = variantBody(form, currency)
    const donorRoot = root.querySelector<HTMLElement>('[data-donor-body]')!
    donorRoot.innerHTML = donorBody(form, data)
    update()
  }

  const update = () => {
    const result = computeVariant(form.config, answerOf(form), currency)
    const total = result.ok && !result.belowNisab ? result.total : 0n
    const answers = angkaAnswers(form.fields, donor.answers, currency)
    const final = total > 0n ? applyFormula(form.formula, total, answers) : total
    const shown = typeof final === 'bigint' && final > 0n ? final : 0n
    root.querySelectorAll<HTMLElement>('[data-total]').forEach(slot => {
      slot.textContent = shown > 0n ? rp(shown) : 'Belum dipilih'
      slot.classList.toggle('is-empty', shown === 0n)
    })
    // A formula over a not-yet-answered custom field cannot show a total; say so instead of a bare dash.
    const hint = root.querySelector<HTMLElement>('[data-hint]')!
    hint.textContent = total > 0n && typeof final === 'string' ? 'Lengkapi isian tambahan — total dihitung setelah isian lengkap.' : ''
    hint.hidden = !hint.textContent
    const message = !touched ? '' : !result.ok ? result.error : result.belowNisab ? belowNisabMessage(currency) : ''
    const msg = root.querySelector<HTMLElement>('[data-msg]')!
    msg.textContent = message
    msg.hidden = !message
    const rows = result.ok ? result.rows : []
    // Only the zakat calculator draws a breakdown slot; the other variants have none.
    const breakdown = root.querySelector<HTMLElement>('[data-rows]')
    if (breakdown) {
      breakdown.innerHTML = rows.map(row => `<div class="donate-kv"><span>${esc(row.label)}</span><b>${esc(row.value)}</b></div>`).join('')
      breakdown.hidden = rows.length === 0
    }
  }

  const touch = () => { touched = true }

  // Attribution (DESIGN §7, INVENTORY 4.6): the landing page's six UTM parameters travel with the submission, so a
  // report can group submissions by source/medium/campaign. The first set this tab ever saw is kept in
  // sessionStorage, so a donor who browses on to a page without parameters still credits the original link.
  const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id'] as const
  const utm = (): Record<string, string> => {
    const params = new URLSearchParams(location.search)
    let stored: Record<string, string> = {}
    try { stored = JSON.parse(sessionStorage.getItem('donations-utm') ?? '{}') as Record<string, string> } catch { stored = {} }
    const found: Record<string, string> = { ...stored }
    let fresh = false
    for (const key of UTM_KEYS) {
      const value = params.get(key)?.trim()
      if (value) { found[key.slice(4)] = value.slice(0, 100); fresh = true }
    }
    if (fresh) sessionStorage.setItem('donations-utm', JSON.stringify(found))
    return found
  }

  // The checkout (DESIGN §4.1): the browser keeps one idempotency key per tab across retries, so a lost response
  // can be retried safely; the server recomputes every amount and refuses what the box would have missed.
  const keyOf = () => {
    const storageKey = `donate-key:${data.slug}`
    let key = sessionStorage.getItem(storageKey)
    if (!key) { key = crypto.randomUUID(); sessionStorage.setItem(storageKey, key) }
    return key
  }
  const submit = async () => {
    const result = computeVariant(form.config, answerOf(form), currency)
    if (!result.ok || result.belowNisab) { touch(); update(); go(0); return }
    const button = root.querySelector<HTMLButtonElement>('[data-submit]')!
    // The server's refusal (a missing name, a blocked number, a connection failure) sits beside the button that sent
    // the form, not in the amount step's slot, which belongs to the variant's own messages.
    const msg = root.querySelector<HTMLElement>('[data-submit-msg]')!
    msg.hidden = true
    button.disabled = true
    try {
      const response = await fetch('/api/donasi/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: keyOf(), campaignId: data.id, answer: answerOf(form), donor,
          bankAccountId: data.banks.length > 1 ? bankId : null,
          referralCode: new URLSearchParams(location.search).get('ref') ?? '',
          utm: utm(),
          // Turnstile's answer, checked by the server; empty when the institution has no key.
          turnstile: root.querySelector<HTMLInputElement>('[data-turnstile-token]')?.value ?? '',
        }),
      })
      const body = await response.json() as CheckoutResponse | { error: string }
      if (!response.ok || !('donation' in body)) {
        msg.textContent = 'error' in body ? body.error : 'Donasi gagal dikirim. Coba lagi.'
        msg.hidden = false
        button.disabled = false
        return
      }
      sessionStorage.removeItem(`donate-key:${data.slug}`)
      if (data.turnstileSiteKey) resetTurnstile(root)
      done(root, body)
    } catch {
      msg.textContent = 'Koneksi gagal. Periksa jaringan Anda dan kirim lagi.'
      msg.hidden = false
      button.disabled = false
    }
  }
  // ---- Steps: the amount, the bank (only with a choice of banks), then the donor's details.
  const steps: Step[] = ['amount', ...(data.banks.length > 1 ? ['bank' as const] : []), 'donor']
  let at = 0
  let bankId: number | null = data.banks[0]?.id ?? null
  let turnstileMounted = false

  const go = (index: number) => {
    at = Math.max(0, Math.min(steps.length - 1, index))
    const step = steps[at]!
    root.querySelectorAll<HTMLElement>('[data-pane]').forEach(pane => { pane.hidden = pane.dataset.pane !== step })
    root.querySelector<HTMLElement>('[data-step-title]')!.textContent = STEP_TITLES[step]
    root.querySelector<HTMLElement>('[data-step-count]')!.textContent = `Langkah ${at + 1} dari ${steps.length}`
    root.querySelector<HTMLElement>('[data-back]')!.classList.toggle('is-first', at === 0)
    if (step === 'donor') {
      summary()
      // Turnstile mounts once its slot is on screen: a widget rendered into a hidden pane may never settle.
      if (data.turnstileSiteKey && !turnstileMounted) { turnstileMounted = true; mountTurnstile(root) }
    }
    // A new step starts at its top, inside the sheet or on the page.
    const sheet = root.closest<HTMLElement>('.donate-aside')
    if (sheet?.classList.contains('is-open')) sheet.scrollTop = 0
    else if (at > 0 || index !== 0) root.scrollIntoView({ block: 'nearest' })
  }

  /** The donor step's recap of the earlier steps, each with a way back to change it. */
  const summary = () => {
    const bank = data.banks.find(b => b.id === bankId)
    root.querySelector<HTMLElement>('[data-summary-bank]')!.innerHTML = bank
      ? `<span>Transfer ke</span><b>${esc(bank.label)} · ${esc(bank.number)}</b>${steps.includes('bank') ? '<button type="button" class="donate-change" data-goto="bank">Ubah</button>' : ''}`
      : ''
  }

  /** Leaves the amount step only with an amount the server would accept; otherwise its message says why. */
  const next = () => {
    if (steps[at] === 'amount') {
      const result = computeVariant(form.config, answerOf(form), currency)
      if (!result.ok || result.belowNisab || result.total <= 0n) {
        touched = true
        update()
        if (result.ok && !result.belowNisab) {
          const msg = root.querySelector<HTMLElement>('[data-msg]')!
          msg.textContent = 'Pilih atau isi nominal donasi dulu.'
          msg.hidden = false
        }
        return
      }
    }
    go(at + 1)
  }

  root.addEventListener('click', event => {
    touch()
    const target = (event.target as HTMLElement).closest('button')
    if (!target) return
    if (target.dataset.submit !== undefined) { void submit(); return }
    if (target.dataset.next !== undefined) { next(); return }
    if (target.dataset.back !== undefined) {
      if (at > 0) go(at - 1)
      else closeSheet()
      return
    }
    if (target.dataset.goto) { go(steps.indexOf(target.dataset.goto as Step)); return }
    if (target.dataset.bankPick) {
      bankId = Number(target.dataset.bankPick)
      root.querySelectorAll<HTMLElement>('[data-bank-pick]').forEach(b => {
        const on = b === target
        b.classList.toggle('is-on', on)
        b.setAttribute('aria-checked', String(on))
      })
      return
    }
    if (target.dataset.pick) { setNum('pick', Number(target.dataset.pick)); setNum('custom', 0); render() }
    else if (target.dataset.step) {
      const key = target.dataset.step
      setNum(key, Math.max(Number(target.dataset.min ?? 0), num(key) + Number(target.dataset.by)))
      render()
    } else if (target.dataset.animal) { setNum('animal', Number(target.dataset.animal)); render() }
    else if (target.dataset.kind) { state.kind = target.dataset.kind; render() }
  })
  root.addEventListener('input', event => {
    touch()
    root.querySelector<HTMLElement>('[data-submit-msg]')!.hidden = true
    const target = event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    const input = target as HTMLInputElement
    // The variant's own inputs: the names of a qurban or fitrah, and typed amounts or quantities.
    if (input.dataset.name !== undefined) { setName(Number(input.dataset.name), input.value); update(); return }
    const inKey = input.dataset.in
    if (inKey && inKey !== 'irrigation') {
      setNum(inKey, digits(input.value))
      input.value = shownIn(inKey, num(inKey), currency)
      // Typing another amount replaces the picked preset, so its button no longer reads as chosen.
      if (inKey === 'custom') root.querySelectorAll('[data-pick]').forEach(b => b.classList.toggle('is-on', num('custom') === 0 && num('pick') === Number((b as HTMLElement).dataset.pick)))
      update()
      return
    }
    const answerKey = input.dataset.answer
    if (answerKey) {
      donor.answers[answerKey] = target.value
      update()
      return
    }
    const key = input.dataset.donor
    if (!key) return
    if (key === 'anonim') { donor.anonim = input.checked; return }
    donor[key as 'salutation' | 'name' | 'whatsapp' | 'email' | 'prayer'] = target.value
    update()
  })
  root.addEventListener('change', event => {
    touch()
    const select = event.target as HTMLSelectElement
    if (select.dataset.donor === 'salutation') donor.salutation = select.value
    if (select.dataset.answer) { donor.answers[select.dataset.answer] = select.value; update() }
    if (select.dataset.in === 'irrigation') { setNum('irrigation', Number(select.value)); update() }
  })
  // Enter in a field moves on instead of doing nothing (there is no <form> to submit).
  root.addEventListener('keydown', event => {
    const target = event.target as HTMLElement
    if (event.key !== 'Enter' || target.tagName !== 'INPUT') return
    event.preventDefault()
    if (steps[at] === 'donor') void submit()
    else next()
  })
  render()
  go(0)
}

type Step = 'amount' | 'bank' | 'donor'
const STEP_TITLES: Record<Step, string> = { amount: 'Pilih nominal', bank: 'Pilih rekening tujuan', donor: 'Data Anda' }

const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>'

// ---- The sheet (narrow screens): open while the address ends in #donate, so the back button closes it.
const SHEET_HASH = '#donate'
const aside = () => document.getElementById('donate')
let openedHere = false

function syncSheet() {
  const box = aside()
  if (!box || box.classList.contains('is-done')) return
  const open = location.hash === SHEET_HASH
  box.classList.toggle('is-open', open)
  document.documentElement.classList.toggle('donate-sheet-open', open)
  if (!open) openedHere = false
}

function openSheet() {
  if (location.hash === SHEET_HASH) { syncSheet(); return }
  openedHere = true
  location.hash = SHEET_HASH
}

function closeSheet() {
  if (location.hash !== SHEET_HASH) return
  // Opened from this page: step back in history, so the back button does not reopen it. Arrived with the hash: drop it.
  if (openedHere) history.back()
  else { history.replaceState(null, '', location.pathname + location.search); syncSheet() }
}

const boot = () => {
  const root = document.getElementById('donate-box')
  const config = document.getElementById('donate-config')
  if (!root || !config) return
  let data: BoxData
  try { data = JSON.parse(config.textContent!) as BoxData } catch { return }
  if (data.closed) { root.closest('.donate-aside')?.remove(); return }
  root.innerHTML = `
    <div class="donate-head">
      <button type="button" class="donate-back" data-back aria-label="Kembali">${ARROW}</button>
      <div class="donate-head-text"><p class="donate-head-title" data-step-title></p><p class="donate-head-count" data-step-count></p></div>
    </div>
    <section class="donate-pane" data-pane="amount">
      <div data-variant class="donate-variant"></div>
      <div class="donate-total"><span>Total donasi</span><b data-total>Belum dipilih</b></div>
      <p class="donate-msg" data-msg hidden></p>
      <div class="donate-actions"><button type="button" class="donate-submit" data-next>Lanjut</button></div>
    </section>
    ${data.banks.length > 1 ? `<section class="donate-pane" data-pane="bank" hidden>
      <p class="donate-hint">Transfer bank, dicek manual oleh tim kami.</p>
      <div class="donate-list" role="radiogroup" aria-label="Rekening tujuan">${data.banks.map((bank, i) =>
        `<button type="button" role="radio" aria-checked="${i === 0}" data-bank-pick="${bank.id}" class="${choice(i === 0)} donate-bank-choice"><span><b>${esc(bank.label)}</b><small>${esc(bank.number)} · a.n. ${esc(bank.holder)}</small></span></button>`).join('')}</div>
      <div class="donate-actions"><button type="button" class="donate-submit" data-next>Lanjut</button></div>
    </section>` : ''}
    <section class="donate-pane" data-pane="donor" hidden>
      <div class="donate-summary">
        <div class="donate-summary-row"><span>Total donasi</span><b data-total>Belum dipilih</b><button type="button" class="donate-change" data-goto="amount">Ubah</button></div>
        <div class="donate-summary-row" data-summary-bank></div>
      </div>
      <p class="donate-hint donate-hint-row" data-hint hidden></p>
      <div data-donor-body class="donate-variant"></div>
      ${data.turnstileSiteKey ? `<div class="turnstile-slot" data-turnstile data-sitekey="${esc(data.turnstileSiteKey)}"></div>
        <input type="hidden" data-turnstile-token value="" />` : ''}
      <p class="donate-msg donate-msg-submit" data-submit-msg role="alert" hidden></p>
      <div class="donate-actions"><button type="button" class="donate-submit" data-submit>${esc(data.form.texts.button)}</button></div>
    </section>`
  mount(root, data)
  // Every "Donasi sekarang" link on the page opens the sheet; on wide screens the hash only scrolls to the box.
  document.querySelectorAll<HTMLAnchorElement>('a[href="#donate"]').forEach(link => link.addEventListener('click', event => {
    if (!window.matchMedia('(max-width: 999px)').matches) return
    event.preventDefault()
    openSheet()
  }))
  window.addEventListener('hashchange', syncSheet)
  syncSheet()
}

boot()

/** The confirmation the box shows after the checkout: the invoice number, the payable total with its unique code,
 *  the bank to transfer to, and the private invoice link to keep (DESIGN §6 — the link is the disclosure, so the
 *  donor is told what it is worth). The invoice page itself opens it. */
function done(root: HTMLElement, result: CheckoutResponse) {
  const donation = result.donation
  const kv = (label: string, value: string) => `<div class="donate-kv"><span>${esc(label)}</span><b>${esc(value)}</b></div>`
  const link = `${location.origin}/invoice/${donation.invoice}#${result.token}`
  sessionStorage.setItem(`invoice-token:${donation.invoice}`, result.token)
  root.innerHTML = `
    <div class="donate-done">
      <p class="donate-done-title">Terima kasih. Donasi Anda tercatat.</p>
      <p class="donate-done-invoice">Nomor invoice <b>${esc(donation.invoice)}</b></p>
      <div class="donate-done-box">
        ${kv('Total transfer', displayDecimal(donation.payable, donation.currency))}
        ${donation.uniqueCode === null ? '' : kv('Kode unik', String(donation.uniqueCode))}
        ${donation.bank === null ? '' : kv('Bank', donation.bank.label) + kv('Nomor rekening', donation.bank.number) + kv('Atas nama', donation.bank.holder)}
      </div>
      <p class="donate-done-note">Transfer sesuai jumlah di atas${donation.uniqueCode === null ? '' : ' (termasuk kode uniknya)'}, lalu tim kami akan mencocokkan donasi Anda.</p>
      <div class="donate-done-link">
        <p><b>Simpan tautan invoice Anda.</b> Tautan ini pribadi — simpan atau bagikan hanya ke diri sendiri.</p>
        <a class="donate-submit donate-done-open" href="${esc(link)}">Buka invoice</a>
        <button type="button" class="donate-secondary" data-copy-link>Salin tautan invoice</button>
      </div>
    </div>`
  // The box is the confirmation now: the "Donasi sekarang" buttons would only lead back to it. On a phone the sheet
  // closes and the confirmation takes the box's place on the page.
  document.getElementById('donate-cta')?.remove()
  document.querySelectorAll('.campaign-donate-btn').forEach(link => link.remove())
  const box = aside()
  if (box) {
    box.classList.remove('is-open')
    box.classList.add('is-done')
    document.documentElement.classList.remove('donate-sheet-open')
    if (location.hash === SHEET_HASH) history.replaceState(null, '', location.pathname + location.search)
    box.scrollIntoView({ block: 'start' })
  }
  const copy = root.querySelector<HTMLButtonElement>('[data-copy-link]')!
  copy.addEventListener('click', () => {
    navigator.clipboard.writeText(link).then(
      () => { copy.textContent = 'Tautan tersalin' },
      () => { copy.textContent = 'Gagal menyalin — buka invoice lalu simpan alamatnya' },
    )
  })
}

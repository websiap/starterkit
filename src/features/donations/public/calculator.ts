// The wealth calculator embed's client entry (INVENTORY 13.6): the zakat calculator on its own, computed with the same
// exact arithmetic the donation form charges by (form-meta's computeVariant), so the figure it shows is the figure the
// checkout would charge. It takes no money: it offers the zakat campaign that is listed.
import { belowNisabMessage, computeVariant, ZAKAT_KINDS, ZAKAT_KIND_META, DEFAULT_DONOR, DEFAULT_TEXTS, FORM_DEFAULTS, type VariantAnswer, type ZakatKind } from '@/features/donations/form-meta'
import { displayAmount, type Currency } from '@/features/donations/money'

type Config = { currency: Currency; target: string }

const config: Config = JSON.parse(document.getElementById('calc-config')?.textContent ?? '{}') as Config
const currency: Currency = config.currency === 'MYR' ? 'MYR' : 'IDR'
const form = { type: 'zakat' as const, config: FORM_DEFAULTS.zakat, donor: DEFAULT_DONOR, fields: [], formula: null, texts: DEFAULT_TEXTS }
const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const digits = (value: string) => {
  const n = Number(value.replace(/\D+/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}
const grouped = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

const state: { kind: ZakatKind; income: number; debt: number; grams: number; harvest: number; irrigation: number } =
  { kind: 'penghasilan', income: 0, debt: 0, grams: 0, harvest: 0, irrigation: 10 }

const root = document.getElementById('calc')

/** Two typed money fields (or the gold/harvest fields of their kind), as the form's own zakat variant shows them. */
function fields(kind: ZakatKind) {
  const meta = ZAKAT_KIND_META[kind]
  const money = (key: 'income' | 'debt', label: string) =>
    `<label class="donate-field"><span class="donate-label">${esc(label)}</span>
      <input class="donate-input" inputmode="numeric" data-num="${key}" value="${state[key] ? grouped(String(state[key])) : ''}" placeholder="0"></label>`
  if (kind === 'emas') return `<label class="donate-field"><span class="donate-label">Berat emas (gram)</span>
    <input class="donate-input" inputmode="numeric" data-num="grams" value="${state.grams || ''}" placeholder="0"></label>`
  if (kind === 'pertanian') return `
    <label class="donate-field"><span class="donate-label">Hasil panen (kg)</span>
      <input class="donate-input" inputmode="numeric" data-num="harvest" value="${state.harvest || ''}" placeholder="0"></label>
    <label class="donate-field"><span class="donate-label">Pengairan</span>
      <select class="donate-input" data-irrigation>
        <option value="10" ${state.irrigation === 10 ? 'selected' : ''}>Tadah hujan (10%)</option>
        <option value="5" ${state.irrigation === 5 ? 'selected' : ''}>Irigasi berbiaya (5%)</option>
      </select></label>`
  return money('income', meta.a ?? 'Jumlah') + money('debt', meta.b ?? 'Pengurang')
}

const answer = (): VariantAnswer => ({ t: 'zakat', kind: state.kind, income: String(state.income), debt: String(state.debt), grams: state.grams, harvest: state.harvest, irrigation: state.irrigation })

function draw() {
  if (!root) return
  const result = computeVariant(form.config, answer(), currency)
  const total = result.ok && !result.belowNisab ? displayAmount(result.total, currency) : '—'
  const rows = result.ok ? result.rows : []
  root.innerHTML = `
    <div class="donate-pills">${ZAKAT_KINDS.map(kind => `<button type="button" data-kind="${kind}" class="${kind === state.kind ? 'is-on' : ''}">${esc(ZAKAT_KIND_META[kind].label)}</button>`).join('')}</div>
    <div class="donate-variant">${fields(state.kind)}</div>
    ${rows.length ? `<div class="donate-breakdown">${rows.map(row => `<div class="donate-kv"><span>${esc(row.label)}</span><b>${esc(row.value)}</b></div>`).join('')}</div>` : ''}
    ${result.ok && result.belowNisab ? `<p class="donate-note">${esc(belowNisabMessage(currency))}</p>` : ''}
    <div class="donate-total"><span>Zakat Anda</span><b>${esc(total)}</b></div>
    ${config.target && result.ok && !result.belowNisab && result.total > 0n
      ? `<a class="donate-submit" href="${esc(config.target)}" target="_top">Tunaikan sekarang</a>` : ''}`
}

root?.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLElement>('[data-kind]')
  if (!button) return
  state.kind = button.dataset.kind as ZakatKind
  draw()
})

root?.addEventListener('input', event => {
  const input = event.target as HTMLInputElement
  if (input.dataset.num) {
    state[input.dataset.num as 'income' | 'debt' | 'grams' | 'harvest'] = digits(input.value)
    input.value = input.value ? grouped(String(input.value.replace(/\D+/g, ''))) : ''
  }
})

root?.addEventListener('change', event => {
  const select = event.target as HTMLSelectElement
  if (select.matches('[data-irrigation]')) state.irrigation = Number(select.value) === 5 ? 5 : 10
})

draw()

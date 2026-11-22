import { describe, expect, it } from 'vitest'
import { applyFormula, belowNisabMessage, computeVariant, evalFormula, type FormConfig, type VariantAnswer } from './form-meta'
import { parseAmount } from './money'

/** The config of each of the eight donor-facing variants, at their stored shapes. */
const configs = {
  presetCard: { kind: 'preset-card', amounts: [{ n: 50_000, pop: false }, { n: 100_000, pop: true }, { n: 250_000, pop: false }], other: true, min: 1000, max: 500_000_000 } as FormConfig,
  presetList: { kind: 'preset-list', amounts: [{ n: 100_000, l: 'Sedekah', pop: false }, { n: 1_000_000, l: 'Wakaf', pop: true }], other: false, min: 1000, max: 500_000_000 } as FormConfig,
  bebas: { kind: 'bebas', min: 10_000, max: 50_000_000, suggest: 25_000 } as FormConfig,
  paket: { kind: 'paket', name: 'Sembako', unit: 'paket', price: 150_000, max: 20 } as FormConfig,
  multi: { kind: 'multi', items: [{ n: 50_000, l: 'Berbukti puasa' }, { n: 100_000, l: 'Santunan yatim' }], max: 5 } as FormConfig,
  qurban: { kind: 'qurban', animals: [{ n: 3_200_000, l: 'Kambing', share: '1' }, { n: 28_000_000, l: 'Sapi', share: '7' }] } as FormConfig,
  zakat: { kind: 'zakat', gold: 1_350_000, grain: 6_500, kinds: ['penghasilan', 'pertanian', 'emas'] } as FormConfig,
  fitrah: { kind: 'fitrah', price: 40_000 } as FormConfig,
}

describe('the exact variant arithmetic (INVENTORY 3.1–3.8, DESIGN §3.2)', () => {
  it('preset cards take a listed nominal or the custom one', () => {
    const pick: VariantAnswer = { t: 'preset', preset: 100_000, custom: '' }
    const custom: VariantAnswer = { t: 'preset', preset: null, custom: '12345' }
    expect(computeVariant(configs.presetCard!, pick, 'IDR').ok).toBe(true)
    expect(computeVariant(configs.presetCard!, pick, 'IDR')).toMatchObject({ total: 100_000n })
    expect(computeVariant(configs.presetCard!, custom, 'IDR')).toMatchObject({ total: 12_345n })
    // A custom answer wins over a stale preset pick, and obeys the min like any other amount.
    expect(computeVariant(configs.presetCard!, { t: 'preset', preset: 100_000, custom: '7000' }, 'IDR')).toMatchObject({ total: 7000n })
    expect(computeVariant(configs.presetCard!, { t: 'preset', preset: null, custom: '' }, 'IDR')).toMatchObject({ ok: false, error: 'Pilih nominal donasi.' })
  })

  it('free amounts enforce the min and max in stored units', () => {
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '9999' }, 'IDR')).toMatchObject({ ok: false, error: 'Minimal Rp 10.000.' })
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '50000001' }, 'IDR')).toMatchObject({ ok: false })
    // Grouping and sub-unit fractions are refused, never guessed.
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '25.000' }, 'IDR')).toMatchObject({ ok: false })
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '12.345,5' }, 'IDR')).toMatchObject({ ok: false })
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '25000' }, 'IDR')).toMatchObject({ ok: true, total: 25_000n })
  })

  it('packages and multi-packages multiply exactly and cap the quantity', () => {
    expect(computeVariant(configs.paket!, { t: 'paket', qty: 3 }, 'IDR')).toMatchObject({ total: 450_000n })
    expect(computeVariant(configs.paket!, { t: 'paket', qty: 21 }, 'IDR')).toMatchObject({ ok: false, error: 'Maksimal 20 paket.' })
    expect(computeVariant(configs.multi!, { t: 'multi', qtys: [2, 3] }, 'IDR')).toMatchObject({ total: 400_000n })
    expect(computeVariant(configs.multi!, { t: 'multi', qtys: [6, 0] }, 'IDR')).toMatchObject({ ok: false })
    expect(computeVariant(configs.multi!, { t: 'multi', qtys: [0, 0] }, 'IDR')).toMatchObject({ ok: false })
  })

  it('qurban counts shares and keeps the pequrban names with the gift', () => {
    const cow: VariantAnswer = { t: 'qurban', animal: 1, qty: 2, names: ['Ali', 'Fatimah'] }
    expect(computeVariant(configs.qurban!, cow, 'IDR')).toMatchObject({ total: 56_000_000n, beneficiaries: [{ name: 'Ali', share: '7' }, { name: 'Fatimah', share: '7' }] })
    // A seventh shares out to seven equal parts, each bought as one bagian.
    const part: VariantAnswer = { t: 'qurban', animal: 1, qty: 1, names: ['Ali'] }
    expect(computeVariant(configs.qurban!, part, 'IDR')).toMatchObject({ total: 28_000_000n, beneficiaries: [{ name: 'Ali', share: '7' }] })
    // Each bagian carries its own pequrban name, up to a hundred per gift.
    const eight: VariantAnswer = { t: 'qurban', animal: 1, qty: 8, names: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] }
    expect(computeVariant(configs.qurban!, eight, 'IDR')).toMatchObject({ ok: true, total: 224_000_000n })
    const tooMany: VariantAnswer = { t: 'qurban', animal: 1, qty: 101, names: [] }
    expect(computeVariant(configs.qurban!, tooMany, 'IDR')).toMatchObject({ ok: false })
  })

  it('zakat computes the penghasilan, pertanian and emas kinds with the fixed rates', () => {
    // Penghasilan: nisab 85 g × 1.350.000 ÷ 12 = 9.562.500; 2,5% of (income − debt) above it.
    expect(computeVariant(configs.zakat!, { t: 'zakat', kind: 'penghasilan', income: '12000000', debt: '500000', grams: 0, harvest: 0, irrigation: 10 }, 'IDR'))
      .toMatchObject({ ok: true, belowNisab: false, total: 287_500n })
    // Below the nisab it is not an error: the total is zero and the page explains.
    expect(computeVariant(configs.zakat!, { t: 'zakat', kind: 'penghasilan', income: '1000000', debt: '0', grams: 0, harvest: 0, irrigation: 10 }, 'IDR'))
      .toMatchObject({ ok: true, belowNisab: true, total: 0n })
    expect(belowNisabMessage('IDR')).toContain('Di bawah nisab')
    // Pertanian: 653 kg gabah is the nisab; irrigation takes 5% or 10% of the harvest's value (6.500/kg).
    expect(computeVariant(configs.zakat!, { t: 'zakat', kind: 'pertanian', income: '0', debt: '0', grams: 0, harvest: 1000, irrigation: 10 }, 'IDR'))
      .toMatchObject({ ok: true, total: 650_000n })
    expect(computeVariant(configs.zakat!, { t: 'zakat', kind: 'pertanian', income: '0', debt: '0', grams: 0, harvest: 1000, irrigation: 5 }, 'IDR'))
      .toMatchObject({ ok: true, total: 325_000n })
    expect(computeVariant(configs.zakat!, { t: 'zakat', kind: 'pertanian', income: '0', debt: '0', grams: 0, harvest: 652, irrigation: 10 }, 'IDR'))
      .toMatchObject({ ok: true, belowNisab: true, total: 0n })
    // Emas: 85 g is the nisab, at 2,5% of the value.
    expect(computeVariant(configs.zakat!, { t: 'zakat', kind: 'emas', income: '0', debt: '0', grams: 100, harvest: 0, irrigation: 10 }, 'IDR'))
      .toMatchObject({ ok: true, total: 3_375_000n })
  })

  it('fitrah counts souls and keeps their names', () => {
    const family: VariantAnswer = { t: 'fitrah', qty: 4, names: ['A', 'B', 'C', 'D'] }
    expect(computeVariant(configs.fitrah!, family, 'IDR')).toMatchObject({ total: 160_000n, beneficiaries: [{ name: 'A', share: null }, { name: 'B', share: null }, { name: 'C', share: null }, { name: 'D', share: null }] })
  })

  it('the MYR forms show the same arithmetic in sen', () => {
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '500.00' }, 'MYR')).toMatchObject({ ok: true, total: 50_000n })
    expect(computeVariant(configs.bebas!, { t: 'bebas', amount: '12.505' }, 'MYR')).toMatchObject({ ok: false })
  })
})

describe('the total formula (INVENTORY 3.11) and the editor expression', () => {
  it('evaluates over the variant total and named answers with exact rationals', () => {
    expect(applyFormula({ on: true, expr: 'total*1.025' }, 1_000_000n, {})).toBe(1_025_000n)
    // 2.5% of an odd total rounds half away from zero, exactly as money.ts's share does.
    expect(applyFormula({ on: true, expr: 'total*0.025' }, 7n, {})).toBe(0n)
    expect(applyFormula({ on: true, expr: 'total*0.025' }, 30n, {})).toBe(1n)
    expect(applyFormula({ on: true, expr: 'total + donasi*2' }, 1_000_000n, { donasi: 150_000n })).toBe(1_300_000n)
    // An unknown name is an error, never a silent zero.
    expect(applyFormula({ on: true, expr: 'total + pohon*2' }, 1_000_000n, {})).toContain('pohon')
    // Division is exact rationals; only the final result rounds.
    expect(applyFormula({ on: true, expr: 'total/3*3' }, 1n, {})).toBe(1n)
    expect(applyFormula({ on: true, expr: 'total/3' }, 1n, {})).toBe(0n)
  })

  it('the editor formula accepts the same syntax with bigint answers', () => {
    expect(evalFormula('total*1.025', { total: 1_000_000n })).toBe(1_025_000n)
    expect(evalFormula('total + pohon*2', { total: 10n, pohon: 3n })).toBe(16n)
    expect(evalFormula('total + pohon*2', { total: 10n })).toContain('pohon')
  })
})

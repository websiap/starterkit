import { describe, expect, it } from 'vitest'
import { addMonths, discountIn, draft, dueIn, firstDay, firstMonths, onLeave, groupByDue, periodsIn, planText, schedule, spreadDiscount, upcoming, type Fee, type FeeDiscount, type InstallmentParams, type RecurringParams } from './periods'

const monthly = (params: Partial<RecurringParams> = {}, over: Partial<Pick<Fee, 'amount' | 'nextAmount' | 'nextFrom'>> = {}): Fee =>
  ({ planType: 'recurring', params: { interval: 1, periods: null, dueDay: 10, prorate: false, ...params }, name: 'SPP', amount: 300_000, ...over })
const plan = (params: Partial<InstallmentParams> = {}, amount: number | null = 4_000_000): Fee =>
  ({ planType: 'installment', params: { dp: 1_000_000, count: 3, interval: 1, dueDay: 10, ...params }, name: 'Paket UTBK', amount })
const keys = (fee: Fee, start: string, months: string[]) => months.flatMap(month => periodsIn(fee, start, month, 1000).map(period => period.key))
const year = (from: string, count = 12) => Array.from({ length: count }, (_, i) => addMonths(from, i))

describe('calendar', () => {
  it('moves over the year and clamps a due day to the month', () => {
    expect([addMonths('2026-11', 3), addMonths('2026-01', -1), addMonths('2026-12', 0)]).toEqual(['2027-02', '2025-12', '2026-12'])
    expect([dueIn('2027-02', 31), dueIn('2028-02', 31), dueIn('2026-04', 31), dueIn('2026-04', 5)]).toEqual(['2027-02-28', '2028-02-29', '2026-04-30', '2026-04-05'])
  })
  it('bills an enrollment from its start to this month, and the start month when it is ahead', () => {
    expect(firstMonths('2026-10-15', '2026-12-23')).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(firstMonths('2026-12-31', '2026-12-01')).toEqual(['2026-12'])
    expect(firstMonths('2027-02-01', '2026-12-23')).toEqual(['2027-02'])
  })
})

describe('recurring (TC-21)', () => {
  it('hits every month, or every sixth, from the start month on', () => {
    expect(keys(monthly(), '2026-10-20', year('2026-08', 5))).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(keys(monthly({ interval: 6 }), '2026-10-20', year('2026-08', 24))).toEqual(['2026-10', '2027-04', '2027-10', '2028-04'])
    expect(periodsIn(monthly({ interval: 6 }), '2026-10-20', '2026-10', 1000)[0]!.description).toBe('SPP Oktober 2026 – Maret 2027')
  })
  it('ends after its periods, by the calendar', () => {
    expect(keys(monthly({ periods: 6 }), '2026-10-01', year('2026-10', 24))).toEqual(year('2026-10', 6))
    expect(keys(monthly({ interval: 3, periods: 2 }), '2026-10-01', year('2026-10', 24))).toEqual(['2026-10', '2027-01'])
  })
  it('is due on the last day of a shorter month, or on the day of the start date', () => {
    expect(periodsIn(monthly({ dueDay: 31 }), '2026-10-01', '2027-02', 1000)[0]!.dueOn).toBe('2027-02-28')
    expect(periodsIn(monthly({ dueDay: null }), '2026-10-31', '2026-11', 1000)[0]!.dueOn).toBe('2026-11-30')
  })
  it('prorates only the first period, only when the plan says so, rounded down', () => {
    const fee = monthly({ prorate: true })
    // 12 of November's 30 days: 120.000 exactly; 8 of 30 days of 250.000 is 66.666.
    expect(periodsIn(fee, '2026-11-19', '2026-11', 1000)[0]).toMatchObject({ amount: 120_000, description: 'SPP November 2026 (prorata 12/30 hari)' })
    const odd = { ...fee, amount: 250_000 } as Fee
    expect([1, 100, 500, 1000].map(rounding => periodsIn(odd, '2026-11-23', '2026-11', rounding)[0]!.amount)).toEqual([66_666, 66_600, 66_500, 66_000])
    expect(periodsIn(fee, '2026-11-19', '2026-12', 1000)[0]!.amount).toBe(300_000)
    expect(periodsIn(fee, '2026-11-01', '2026-11', 1000)[0]).toMatchObject({ amount: 300_000, description: 'SPP November 2026' })
    expect(periodsIn(monthly(), '2026-11-19', '2026-11', 1000)[0]!.amount).toBe(300_000)
    // A quarter from 16 November: 92 days in November to January, 77 left.
    expect(periodsIn(monthly({ prorate: true, interval: 3 }, { amount: 920_000 }), '2026-11-16', '2026-11', 1)[0]!.amount).toBe(770_000)
  })
  it('takes the new price from its month on and the old one before it (TC-20)', () => {
    const fee = monthly({}, { nextAmount: 350_000, nextFrom: '2027-01' })
    expect(['2026-11', '2026-12', '2027-01', '2027-02'].map(month => periodsIn(fee, '2026-10-01', month, 1000)[0]!.amount)).toEqual([300_000, 300_000, 350_000, 350_000])
    expect(periodsIn(monthly({}, { amount: null }), '2026-10-01', '2026-11', 1000)[0]!.amount).toBeNull()
  })
})

describe('installments (TC-23)', () => {
  it('adds up to the total, the remainder on the last one', () => {
    for (const [amount, dp, count, rounding] of [[4_000_000, 1_000_000, 3, 1000], [4_000_000, 1_000_000, 7, 1000], [999_999, 0, 4, 500], [1_500, 1_000, 3, 1000], [0, 0, 2, 1000]] as const) {
      const periods = schedule(plan({ dp, count }, amount), '2026-10-05', rounding, 20)
      expect(periods).toHaveLength(count + (dp ? 1 : 0))
      expect(periods.reduce((sum, period) => sum + period.amount!, 0)).toBe(amount)
      expect(periods.every(period => period.amount! >= 0)).toBe(true)
    }
    expect(schedule(plan({ count: 7 }), '2026-10-05', 1000, 9).map(period => period.amount)).toEqual([1_000_000, 428_000, 428_000, 428_000, 428_000, 428_000, 428_000, 432_000])
  })
  it('starts a month after a DP, or at once without one', () => {
    expect(schedule(plan(), '2026-10-05', 1000, 9).map(period => [period.key, period.dueOn])).toEqual([['dp', '2026-10-05'], ['cicil-1', '2026-11-10'], ['cicil-2', '2026-12-10'], ['cicil-3', '2027-01-10']])
    expect(schedule(plan({ dp: 0, interval: 2 }), '2026-10-05', 1000, 9).map(period => [period.key, period.dueOn])).toEqual([['cicil-1', '2026-10-10'], ['cicil-2', '2026-12-10'], ['cicil-3', '2027-02-10']])
    expect(schedule(plan({}, null), '2026-10-05', 1000, 9).map(period => period.amount)).toEqual([null, null, null, null])
  })
})

describe('invoices from periods', () => {
  const once = (name: string, amount: number): Fee => ({ planType: 'one_time', params: {}, name, amount })
  const drafts = () => [once('Pendaftaran', 100_000), once('Modul', 50_000), plan(), monthly({ dueDay: 31 })]
    .flatMap(fee => periodsIn(fee, '2026-10-05', '2026-10', 1000)).map(period => draft({ ...period, amount: period.amount! }, '2026-10-07'))

  it('moves a passed due date to the issue date and makes one invoice per due date', () => {
    expect(groupByDue(drafts()).map(group => [group.dueOn, group.lines.map(line => line.key)])).toEqual([['2026-10-07', ['once', 'once', 'dp']], ['2026-10-31', ['2026-10']]])
  })
  it('spreads a discount over the one-time lines only', () => {
    const lines = drafts()
    expect(spreadDiscount(lines, 120_000)).toBe(0)
    expect(lines.map(line => line.discount)).toEqual([100_000, 20_000, 0, 0])
    expect(spreadDiscount(drafts(), 150_001)).toBe(1)
  })
  it('asks for a one-time fee once, in the start month', () => {
    expect(keys(once('Pendaftaran', 1), '2026-10-05', year('2026-08', 6))).toEqual(['once'])
  })
})

describe('discounts (TC-29)', () => {
  const off = (kind: FeeDiscount['kind'], value: number, validFrom = '2026-10', validTo: string | null = null): FeeDiscount => ({ kind, value, validFrom, validTo })
  it('adds the percents, rounds them down, then takes the fixed amounts, never below 0', () => {
    expect(discountIn([off('fixed', 50_000), off('percent', 10), off('percent', 15)], '2026-10', 333_333)).toBe(83_333 + 50_000)
    expect(discountIn([off('percent', 60), off('percent', 60)], '2026-10', 200_000)).toBe(200_000)
    expect(discountIn([off('percent', 50), off('fixed', 150_000)], '2026-10', 200_000)).toBe(200_000)
    expect(['2026-09', '2026-10', '2026-11', '2026-12'].map(month => discountIn([off('fixed', 1, '2026-10', '2026-11')], month, 100))).toEqual([0, 1, 1, 0])
  })
  it('shows the next periods nobody holds yet, with the discount of their month', () => {
    const fee = { ...plan(), discounts: [off('percent', 10, '2026-12')] }
    expect(upcoming(fee, '2026-10-05', '2026-10', 1000, 6, ['dp', 'cicil-1']).map(period => [period.key, period.amount, period.discount])).toEqual([['cicil-2', 1_000_000, 100_000], ['cicil-3', 1_000_000, 100_000]])
    // A leave skips recurring periods only, by their first day.
    const pauses = [{ fromOn: '2026-11-01', toOn: '2026-12-01' }]
    expect(upcoming(monthly(), '2026-10-05', '2026-10', 1000, 3, [], pauses).map(period => period.key)).toEqual(['2026-10', '2027-01', '2027-02'])
    expect(upcoming(plan(), '2026-10-05', '2026-10', 1000, 6, [], pauses)).toHaveLength(4)
    expect([onLeave([{ fromOn: '2026-10-05', toOn: null }], '2026-10', '2026-10-05'), onLeave([{ fromOn: '2026-10-06', toOn: null }], '2026-10', '2026-10-05')]).toEqual([true, false])
    expect(firstDay('2026-09', '2026-10-05')).toBe('2026-09-01') // billed before programs existed, then upgraded
    expect(upcoming(monthly({ interval: 12 }), '2026-10-05', '2026-11', 1000, 3, []).map(period => period.key)).toEqual(['2027-10', '2028-10', '2029-10'])
  })
})

describe('session packages', () => {
  const pack: Fee = { planType: 'credit', params: { sessions: 8, expiresDays: 60, absentUses: true }, name: 'Paket 8 sesi', amount: 480_000 }
  it('asks for the first one by itself, on the start date; the next is the one after the highest number', () => {
    expect(['2026-09', '2026-10', '2026-11', '2027-10'].flatMap(month => periodsIn(pack, '2026-10-05', month, 1000))).toEqual([{ key: 'topup-1', dueOn: '2026-10-05', amount: 480_000, discount: 0, description: 'Paket 8 sesi', sessions: 8 }])
    const discounts: FeeDiscount[] = [{ kind: 'percent', value: 10, validFrom: '2026-12', validTo: null }]
    expect(['2026-11', '2026-12'].map(month => upcoming({ ...pack, discounts }, '2026-10-05', month, 1000, 6, ['topup-1', 'topup-3']).map(period => [period.description, period.discount]))).toEqual([[['Paket 8 sesi, ke-4', 0]], [['Paket 8 sesi, ke-4', 48_000]]])
  })
  it('says it in words', () => {
    expect(planText(pack)).toBe('Paket 8 sesi, berlaku 60 hari sejak lunas, alpa memakai sesi')
    expect(planText({ planType: 'credit', params: { sessions: 4, expiresDays: null, absentUses: false } })).toBe('Paket 4 sesi, tanpa batas waktu')
  })
})

it('says a plan in words', () => {
  expect(planText(monthly({ periods: 6, prorate: true }))).toBe('Berkala tiap bulan, 6 kali, jatuh tempo tanggal 10, prorata di awal')
  expect(planText(plan({ dueDay: 31, interval: 2 }))).toBe('Cicilan: DP Rp 1.000.000 + 3 kali tiap 2 bulan, jatuh tempo akhir bulan')
})

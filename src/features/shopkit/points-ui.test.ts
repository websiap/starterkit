import { describe, expect, it } from 'vitest'
import {
  countEstimateText,
  defaultWindowDates,
  deleteCustomerDescription,
  monthDayLabel,
  nextPeriodHint,
  periodLabel,
  POINT_ENTRY_KIND_LABELS,
  pointsExampleHint,
  REDEMPTION_ACTIONS_FOR,
  refundWarningText,
} from './admin/points-ui'
import { menuTarget, pageAllowed, withViews } from './permissions'

describe('Paket B 16d part 2: admin UI visibility & pure helpers', () => {
  it('routes point.* staff to their first allowed page in Apps and Pelanggan', () => {
    const viewOnly = { full: false, permissions: withViews(['point.view']) }
    const redeemOnly = { full: false, permissions: withViews(['point.redeem']) }
    const editOnly = { full: false, permissions: withViews(['point.edit']) }
    const manageOnly = { full: false, permissions: withViews(['point.manage']) }
    const none = { full: false, permissions: [] }

    expect(menuTarget(viewOnly, '/admin/customer')).toBe('/admin/customer/redemption')
    expect(menuTarget(redeemOnly, '/admin/customer')).toBe('/admin/customer/redemption')
    expect(menuTarget(editOnly, '/admin/customer')).toBe('/admin/customer')
    expect(menuTarget(manageOnly, '/admin/app')).toBe('/admin/app/points')
    expect(menuTarget(manageOnly, '/admin/customer')).toBe('/admin/customer/redemption')
    expect(menuTarget(none, '/admin/app')).toBeNull()
    expect(menuTarget(none, '/admin/customer')).toBeNull()

    expect(pageAllowed(viewOnly, '/admin/app/points')).toBe(false)
    expect(pageAllowed(viewOnly, '/admin/customer')).toBe(false)
    expect(pageAllowed(viewOnly, '/admin/customer/redemption')).toBe(true)
    expect(pageAllowed(manageOnly, '/admin/app/points')).toBe(true)
    expect(pageAllowed({ full: true, permissions: [] }, '/admin/app/points')).toBe(true)
  })

  it('formats next-period hint, count estimate, period label, and month-day', () => {
    expect(nextPeriodHint(null)).toBeNull()
    expect(nextPeriodHint({ hasEntries: false, lastDay: '2026-12-31' })).toBeNull()
    expect(nextPeriodHint({ hasEntries: true, lastDay: '2026-12-31' })).toContain('1 Jan 2027')
    expect(nextPeriodHint({ hasEntries: true, lastDay: null })).toContain('periode baru')

    expect(countEstimateText({ from: '2027-01-01', orders: 500, estimatedRowsWritten: 2500, dailyLimit: 8000, estimatedDays: 1 }))
      .not.toContain('hari')
    expect(countEstimateText({ from: '2027-01-01', orders: 500, estimatedRowsWritten: 2500, dailyLimit: 8000, estimatedDays: 1 }))
      .not.toContain('baris')
    expect(countEstimateText({ from: '2027-01-01', orders: 12000, estimatedRowsWritten: 60000, dailyLimit: 8000, estimatedDays: 2 }))
      .toContain('2 hari')
    expect(POINT_ENTRY_KIND_LABELS.staff).toBe('Diubah staf')
    expect(pointsExampleHint(10_000)).toBe('Contoh: dengan Rp10.000 per poin, dua belanja Rp15.000 digabung menjadi Rp30.000 dan menghasilkan 3 poin.')
    expect(pointsExampleHint(10_001)).toContain('menghasilkan 3 poin')

    expect(periodLabel({ firstDay: '2026-01-01', lastDay: '2026-12-31', usableUntil: '2027-01-31' })).toContain('2026')
    expect(periodLabel({ firstDay: '2026-01-01', lastDay: null, usableUntil: null })).toContain('tidak hangus')
    expect(monthDayLabel('01-31')).toBe('31 Jan')
    expect(defaultWindowDates(2027, '2027-06-15')).toEqual({ firstDay: '2027-06-15', lastDay: '2027-12-31' })
    expect(defaultWindowDates(2028, '2027-06-15')).toEqual({ firstDay: '2028-01-01', lastDay: '2028-12-31' })
  })

  it('builds refund warnings without leaking balance when omitted, and stays silent when unchanged', () => {
    expect(refundWarningText(null)).toBeNull()
    expect(refundWarningText({ pointsLost: 10, pendingLost: 0, currentBalance: 5, nextBalance: -5, pointsMinus: 5, periodClosed: true, ready: true, toBalance: 0, toMoney: 0, customerDeleted: false })).toBeNull()
    expect(refundWarningText({ pointsLost: 0, pendingLost: 0, currentBalance: 5, nextBalance: 5, pointsMinus: 0, periodClosed: false, ready: true, toBalance: 0, toMoney: 0, customerDeleted: false })).toBeNull()

    const noView = refundWarningText({ pointsLost: 10, pendingLost: 2, currentBalance: 0, nextBalance: 0, pointsMinus: 5, periodClosed: false, ready: true } as never)
    expect(noView).toContain('10 poin')
    expect(noView).toContain('5 poin menjadi minus')
    expect(noView).toContain('2 poin yang masih menunggu')

    const withoutBalanceKey = refundWarningText({ pointsLost: 10, pendingLost: 0, pointsMinus: 5, periodClosed: false, ready: true } as never)
    expect(withoutBalanceKey).toContain('10 poin')
    expect(withoutBalanceKey).not.toContain('saldo menjadi')
  })

  it('formats customer delete descriptions and allowed redemption transitions', () => {
    expect(deleteCustomerDescription({ canDelete: false, reason: 'Ada penukaran RD-ABC123.', waitingRedemptions: 1, pointsLost: 10 }))
      .toBe('Ada penukaran RD-ABC123.')
    expect(deleteCustomerDescription({ canDelete: true, reason: null, waitingRedemptions: 0, pointsLost: 25 }))
      .toContain('25 poin')
    expect(deleteCustomerDescription({ canDelete: true, reason: null, waitingRedemptions: 0, pointsLost: 0 }))
      .not.toContain('hangus')

    expect(REDEMPTION_ACTIONS_FOR.waiting).toEqual(['approve', 'reject'])
    expect(REDEMPTION_ACTIONS_FOR.approved).toEqual(['done', 'reject'])
    expect(REDEMPTION_ACTIONS_FOR.done).toEqual([])
    expect(REDEMPTION_ACTIONS_FOR.rejected).toEqual([])
    expect(REDEMPTION_ACTIONS_FOR.cancelled).toEqual([])
  })
})

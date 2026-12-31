// Part 2 (0.3.1): /akun/poin in January — every combination of two open periods, yearly limits used up or not,
// points in old / new / both, with and without a window, asserting storeRewards matches redeemReward verbatim.
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { post } from './ledger'
import { savePointSettings } from './points'
import { inMain, poShop } from './po.sample'
import { redeemReward, saveReward, saveRewardSchedule, saveRewardWindow, storeRewards } from './rewards'

const jakarta = (year: number, month: number, day: number, hour = 10) =>
  Date.UTC(year, month - 1, day, hour - 7, 0, 0)

describe('January two-open-periods parity between storeRewards and redeemReward (0.3.1 Part 2)', () => {
  it('matches storeRewards availability & message with real redeemReward across all combinations', async () => {
    const s = await poShop()
    const jan10 = jakarta(2027, 1, 10, 10)
    const tok = 'a'.repeat(64)
    const hash = (await sessionHash(tok))!
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)

    const pointsCases = ['old', 'new', 'both'] as const
    const limitCases = [
      { oldUsed: false, newUsed: false },
      { oldUsed: true, newUsed: false },
      { oldUsed: false, newUsed: true },
      { oldUsed: true, newUsed: true },
    ]
    const scheduleCases = ['always', 'win_old_open', 'win_old_upcoming', 'win_new_upcoming', 'win_both_open', 'no_window'] as const

    let checked = 0
    for (const pts of pointsCases) {
      for (const lim of limitCases) {
        for (const sched of scheduleCases) {
          const label = `pts=${pts} oldUsed=${lim.oldUsed} newUsed=${lim.newUsed} sched=${sched}`
          const result = await inMain((sql, storage) => {
            sql.exec('DELETE FROM shopkit_redemption_points; DELETE FROM shopkit_redemptions; DELETE FROM shopkit_reward_windows; DELETE FROM shopkit_rewards; DELETE FROM shopkit_point_entries; DELETE FROM shopkit_point_periods; DELETE FROM shopkit_customer_sessions; DELETE FROM auth_attempts')
            putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
            const savedPts = savePointSettings(storage, 1, { enabled: true, from: '2027-01-01', for: 'all', per: 10_000, when: 'paid', yearly: true, until: '01-31', arrivalDays: 14, waitDays: 7 }, jan10, 'https://toko.example')
            if (!('ok' in savedPts)) throw new Error(`savePointSettings failed: ${JSON.stringify(savedPts)}`)
            sql.exec("INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, NULL)", hash, budiId, jan10, jan10 + 86_400_000)
            // Two open periods in January 2027: 2026 (usable until 2027-01-31) and 2027 (usable until 2028-01-31).
            sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (1, '2026-01-01', '2026-12-31', '2027-01-31', 10000, NULL)")
            sql.exec("INSERT INTO shopkit_point_periods (id, first_day, last_day, usable_until, rupiah_per_point, closed_at) VALUES (2, '2027-01-01', '2027-12-31', '2028-01-31', 10000, NULL)")
            if (pts === 'old' || pts === 'both') post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 1, delta: 20, kind: 'staff', reason: 'Old', actorId: 1, at: jan10 })
            if (pts === 'new' || pts === 'both') post(sql, 'shopkit_point_entries', { customerId: budiId, periodId: 2, delta: 20, kind: 'staff', reason: 'New', actorId: 1, at: jan10 })

            const rwRes = saveReward(sql, { name: 'Voucher', points: 10, description: '', image: null, stock: 10, visible: true, requires: 'none' }, null, jan10)
            if (!rwRes || !('id' in rwRes)) throw new Error(`saveReward failed: ${JSON.stringify(rwRes)}`)
            const rwId = rwRes.id
            const schRes = saveRewardSchedule(sql, { mode: sched === 'always' ? 'always' : 'windows', yearMax: 1 }, 1)
            if (!('ok' in schRes)) throw new Error(`saveRewardSchedule failed: ${JSON.stringify(schRes)}`)

            if (sched === 'win_old_open' || sched === 'win_both_open') {
              saveRewardWindow(sql, { periodId: 1, name: 'W26', firstDay: '2027-01-05', lastDay: '2027-01-25', maxPerCustomer: null }, null, jan10)
            }
            if (sched === 'win_old_upcoming') {
              saveRewardWindow(sql, { periodId: 1, name: 'W26-Next', firstDay: '2027-01-15', lastDay: '2027-01-25', maxPerCustomer: null }, null, jan10)
            }
            if (sched === 'win_new_upcoming') {
              saveRewardWindow(sql, { periodId: 2, name: 'W27-Next', firstDay: '2027-02-01', lastDay: '2027-02-20', maxPerCustomer: null }, null, jan10)
            }
            if (sched === 'win_both_open') {
              saveRewardWindow(sql, { periodId: 2, name: 'W27', firstDay: '2027-01-05', lastDay: '2027-01-25', maxPerCustomer: null }, null, jan10)
            }

            if (lim.oldUsed) {
              sql.exec(
                `INSERT INTO shopkit_redemptions (code, customer_id, reward_id, reward_name, points_each, qty, points_total, limit_year, status, requires, created_at, updated_at, idempotency_key)
                 VALUES ('RD-OLD1', ?, ?, 'Voucher', 10, 1, 10, '2026', 'done', 'none', ?, ?, 'k-old')`,
                budiId, rwId, jan10 - 1000, jan10 - 1000,
              )
            }
            if (lim.newUsed) {
              sql.exec(
                `INSERT INTO shopkit_redemptions (code, customer_id, reward_id, reward_name, points_each, qty, points_total, limit_year, status, requires, created_at, updated_at, idempotency_key)
                 VALUES ('RD-NEW1', ?, ?, 'Voucher', 10, 1, 10, '2027', 'done', 'none', ?, ?, 'k-new')`,
                budiId, rwId, jan10 - 1000, jan10 - 1000,
              )
            }

            const view = storeRewards(sql, hash, jan10)!
            const avail = view.rewards[0]!.availability
            const redeemed = redeemReward(storage, hash, {
              rewardId: rwId, qty: 1, seen: view.usable, seenPoints: 10, seenRequires: 'none',
            }, `jan-${label}`, 'https://toko.example', jan10)
            return { view, avail, redeemed }
          })

          checked++
          if (result.avail.canRedeem) {
            expect(result.redeemed, `${label}: view said canRedeem`).toHaveProperty('ok', true)
          } else {
            expect(result.redeemed, `${label}: view said blocked`).toHaveProperty('status', 409)
            if (result.redeemed && 'error' in result.redeemed) {
              expect(result.redeemed.error, `${label}: message mismatch`).toBe(result.avail.message)
            }
          }
          // When upcoming window belongs to 2026 and 2026 yearly limit is already used up, never show "sisa 1 kali" from 2027 or "Penukaran dibuka…"
          if (sched === 'win_old_upcoming' && lim.oldUsed) {
            expect(result.view.limitYear, label).toBe('2026')
            expect(result.view.yearLeft, label).toBe(0)
            expect(result.avail.reason, label).toBe('year_limit')
            expect(result.avail.message, label).toBe('Batas penukaran tahun 2026 sudah tercapai.')
          }
        }
      }
    }
    expect(checked).toBe(72)
  })
})

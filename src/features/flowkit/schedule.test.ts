import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin } from '../../../tests/helpers'
import { computeNextScheduleAt } from './apps/core'
import { listAppCatalog } from './apps/registry'
import { normalizeScheduleTimezone, resolveEditorSelectValue } from './schedule'
import { summarizeStep } from './app/StepFields'
import type { Step } from './contract'

function makeStep(overrides: Partial<Step>): Step {
  return {
    id: 1,
    flow_id: 1,
    position: 0,
    type: 'trigger',
    app_key: 'scheduler',
    action_key: 'everyDay',
    name: 'Setiap Hari',
    connection_id: null,
    parameters: {},
    last_test: null,
    created_at: 0,
    updated_at: 0,
    ...overrides,
  }
}

describe('Flowkit scheduler timezones', () => {
  it('exposes timezone select with WIB default and hour 7 for daily and weekly triggers', () => {
    const scheduler = listAppCatalog().find(a => a.key === 'scheduler')
    expect(scheduler).toBeDefined()

    const everyHour = scheduler!.triggers.find(t => t.key === 'everyHour')!
    expect(everyHour.description).not.toContain('UTC')

    for (const key of ['everyDay', 'everyWeek'] as const) {
      const trig = scheduler!.triggers.find(t => t.key === key)!
      const tzField = trig.fields.find(f => f.key === 'timezone')
      expect(tzField).toBeDefined()
      expect(tzField!.type).toBe('select')
      expect(tzField!.defaultValue).toBe('WIB')
      expect(tzField!.options?.map(o => o.value)).toEqual(['WIB', 'WITA', 'WIT', 'UTC'])
      expect(tzField!.options?.map(o => o.label)).toEqual(['WIB (UTC+7)', 'WITA (UTC+8)', 'WIT (UTC+9)', 'UTC'])

      const hourField = trig.fields.find(f => f.key === 'hour')
      expect(hourField?.label).toBe('Jam (0–23)')
      expect(hourField?.defaultValue).toBe(7)
    }
  })

  it('computes next everyDay occurrence for WIB, WITA, WIT, and UTC', () => {
    // 2026-12-28 00:00:00Z = Mon 07:00 WIB, 08:00 WITA, 09:00 WIT
    const now = Date.parse('2026-12-27T20:00:00Z') // Sun 20:00Z = Mon 03:00 WIB, 04:00 WITA, 05:00 WIT

    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'UTC', hour: 7, minute: 0 }, now)).toISOString())
      .toBe('2026-12-28T07:00:00.000Z')
    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'WIB', hour: 7, minute: 0 }, now)).toISOString())
      .toBe('2026-12-28T00:00:00.000Z')
    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'WITA', hour: 7, minute: 0 }, now)).toISOString())
      .toBe('2026-12-27T23:00:00.000Z')
    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'WIT', hour: 7, minute: 0 }, now)).toISOString())
      .toBe('2026-12-27T22:00:00.000Z')
  })

  it('handles day and week borders in both directions', () => {
    // Day border: local is already Monday while UTC is still Sunday
    const sunLateUtc = Date.parse('2026-12-27T22:00:00Z') // Mon 05:00 WIB
    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'WIB', hour: 6, minute: 0 }, sunLateUtc)).toISOString())
      .toBe('2026-12-27T23:00:00.000Z') // Mon 06:00 WIB = Sun 23:00 UTC

    // Day border forward: local time already passed 00:30 WIB, so next run is next WIB day
    const tueEarlyWib = Date.parse('2026-12-28T17:30:00Z') // Tue 00:30 WIB
    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'WIB', hour: 0, minute: 15 }, tueEarlyWib)).toISOString())
      .toBe('2026-12-29T17:15:00.000Z') // Wed 00:15 WIB

    // Week border: Monday 06:00 WIB is Sunday 23:00 UTC
    expect(new Date(computeNextScheduleAt('everyWeek', { dayOfWeek: 1, timezone: 'WIB', hour: 6, minute: 0 }, sunLateUtc)).toISOString())
      .toBe('2026-12-27T23:00:00.000Z')

    // Week border: Sunday 02:00 WIT is Saturday 17:00 UTC
    const satLateUtc = Date.parse('2026-12-26T16:00:00Z') // Sun 01:00 WIT
    expect(new Date(computeNextScheduleAt('everyWeek', { dayOfWeek: 0, timezone: 'WIT', hour: 2, minute: 0 }, satLateUtc)).toISOString())
      .toBe('2026-12-26T17:00:00.000Z')

    // Week border other way: local is already Monday 06:00 WIB (Sunday 23:00 UTC), schedule Sunday 05:00 WIB -> next week
    const monMorningWib = Date.parse('2026-12-27T23:00:00Z') // Mon 06:00 WIB
    expect(new Date(computeNextScheduleAt('everyWeek', { dayOfWeek: 0, timezone: 'WIB', hour: 5, minute: 0 }, monMorningWib)).toISOString())
      .toBe('2027-01-02T22:00:00.000Z') // Sun 2027-01-03 05:00 WIB
  })

  it('advances to the next day or week when now is exactly at the scheduled time', () => {
    const exactMon7Wib = Date.parse('2026-12-28T00:00:00Z') // Mon 07:00:00.000 WIB
    expect(new Date(computeNextScheduleAt('everyDay', { timezone: 'WIB', hour: 7, minute: 0 }, exactMon7Wib)).toISOString())
      .toBe('2026-12-29T00:00:00.000Z')

    expect(new Date(computeNextScheduleAt('everyWeek', { dayOfWeek: 1, timezone: 'WIB', hour: 7, minute: 0 }, exactMon7Wib)).toISOString())
      .toBe('2027-01-04T00:00:00.000Z')

    const exactUtc = Date.parse('2026-12-28T07:00:00Z')
    expect(new Date(computeNextScheduleAt('everyDay', { hour: 7, minute: 0 }, exactUtc)).toISOString())
      .toBe('2026-12-29T07:00:00.000Z')
  })

  it('treats missing or unknown timezone as UTC for both daily and weekly schedules', () => {
    const now = Date.parse('2026-12-28T01:00:00Z')
    const expectedDaily = '2026-12-28T07:30:00.000Z'
    const expectedWeekly = '2026-12-28T06:00:00.000Z'

    for (const tz of [undefined, null, '', 'PST', 'Asia/Jakarta', 'wib', '__proto__', 7]) {
      expect(normalizeScheduleTimezone(tz)).toBe('UTC')
      expect(new Date(computeNextScheduleAt('everyDay', { hour: 7, minute: 30, timezone: tz }, now)).toISOString())
        .toBe(expectedDaily)
      expect(new Date(computeNextScheduleAt('everyWeek', { dayOfWeek: 1, hour: 6, minute: 0, timezone: tz }, now)).toISOString())
        .toBe(expectedWeekly)
    }
  })

  it('queues an old step without timezone (or unknown timezone) in UTC when activated on the server', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const cases: { actionKey: 'everyDay' | 'everyWeek'; params: Record<string, unknown> }[] = [
      { actionKey: 'everyDay', params: { hour: 2, minute: 15 } },
      { actionKey: 'everyDay', params: { hour: 2, minute: 15, timezone: 'PST' } },
      { actionKey: 'everyWeek', params: { dayOfWeek: 1, hour: 6, minute: 0 } },
    ]

    for (const { actionKey, params } of cases) {
      const created = await db.flowkitCreateFlow(user.id, { name: `Jadwal lama ${actionKey}` })
      if ('error' in created) throw new Error(created.error)
      const flow = created.flow

      await db.flowkitAddStep(user.id, flow.id, {
        type: 'trigger',
        app_key: 'scheduler',
        action_key: actionKey,
        parameters: params as Record<string, string | number>,
      })
      const before = Date.now()
      await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })
      const after = Date.now()

      const stub = env.DB.get(env.DB.idFromName('main'))
      const runAt = await runInDurableObject(stub, (instance) => {
        const sql = (instance as unknown as { ctx: { storage: { sql: SqlStorage } } }).ctx.storage.sql
        const row = sql.exec<{ run_at: number }>(
          "SELECT run_at FROM flowkit_jobs WHERE flow_id = ? AND kind = 'schedule_tick' AND status = 'pending'",
          flow.id,
        ).toArray()[0]
        return row?.run_at ?? null
      })

      expect(runAt).not.toBeNull()
      const expectedBefore = computeNextScheduleAt(actionKey, { ...params, timezone: 'UTC' }, before)
      const expectedAfter = computeNextScheduleAt(actionKey, { ...params, timezone: 'UTC' }, after)
      expect([expectedBefore, expectedAfter]).toContain(runAt)
      const dt = new Date(runAt!)
      expect(dt.getUTCHours()).toBe(params.hour)
      expect(dt.getUTCMinutes()).toBe(params.minute)
    }
  })

  it('shows UTC in editor select and step summaries for old or unknown timezones, never default WIB', () => {
    expect(resolveEditorSelectValue('scheduler', 'timezone', undefined, 'WIB')).toBe('UTC')
    expect(resolveEditorSelectValue('scheduler', 'timezone', null, 'WIB')).toBe('UTC')
    expect(resolveEditorSelectValue('scheduler', 'timezone', '', 'WIB')).toBe('UTC')
    expect(resolveEditorSelectValue('scheduler', 'timezone', 'PST', 'WIB')).toBe('UTC')
    expect(resolveEditorSelectValue('scheduler', 'timezone', 'WIB', 'WIB')).toBe('WIB')
    expect(resolveEditorSelectValue('scheduler', 'timezone', 'WITA', 'WIB')).toBe('WITA')
    expect(resolveEditorSelectValue('scheduler', 'timezone', 'WIT', 'WIB')).toBe('WIT')
    expect(resolveEditorSelectValue('scheduler', 'timezone', 'UTC', 'WIB')).toBe('UTC')
    // Other select fields keep using defaultValue
    expect(resolveEditorSelectValue('filter', 'combinator', undefined, 'and')).toBe('and')

    expect(summarizeStep(makeStep({ action_key: 'everyDay', parameters: { hour: 2, minute: 5 } })))
      .toBe('Setiap hari 02:05 UTC')
    expect(summarizeStep(makeStep({ action_key: 'everyDay', parameters: { hour: 2, minute: 5, timezone: 'UNKNOWN' } })))
      .toBe('Setiap hari 02:05 UTC')
    expect(summarizeStep(makeStep({ action_key: 'everyDay', parameters: { hour: 7, minute: 0, timezone: 'WIB' } })))
      .toBe('Setiap hari 07:00 WIB')
    expect(summarizeStep(makeStep({ action_key: 'everyWeek', parameters: { dayOfWeek: 1, hour: 6, minute: 0 } })))
      .toBe('Mingguan Senin 06:00 UTC')
    expect(summarizeStep(makeStep({ action_key: 'everyWeek', parameters: { dayOfWeek: 3, hour: 8, minute: 30, timezone: 'WIT' } })))
      .toBe('Mingguan Rabu 08:30 WIT')
    expect(summarizeStep(makeStep({ action_key: 'everyHour', parameters: { minute: 15 } })))
      .toBe('Setiap jam menit :15')
  })
})

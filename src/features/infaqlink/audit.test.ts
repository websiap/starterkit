/** @jsxImportSource react */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import Home from './app/Home'
import { audit, listAudit } from './audit'
import { sqlTest } from './testing-sql'

function addUser(sql: Parameters<Parameters<typeof sqlTest>[1]>[0], username: string, displayName: string, role: 'admin' | 'member' = 'admin') {
  sql.exec(
    "INSERT INTO users (username, password_hash, role, must_change_password, active, created_at, display_name) VALUES (?, 'x', ?, 0, 1, '2026-01-01T00:00:00.000Z', ?)",
    username,
    role,
    displayName,
  )
  return sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', username).one().id
}

function renderMemberGreeting(display_name: string | undefined, username: string) {
  const context = { user: { id: 1, username, display_name, role: 'member', must_change_password: false, active: true, created_at: '2026-01-01T00:00:00.000Z' } }
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(
        Routes,
        null,
        createElement(
          Route,
          { element: createElement(Outlet, { context }) },
          createElement(Route, { index: true, element: createElement(Home) }),
        ),
      ),
    ),
  )
}

describe('account names in greeting', () => {
  it('shows display_name when set and falls back to username when empty or blank', () => {
    expect(renderMemberGreeting('Siti Aminah', 'google_ab12cd34')).toContain('Halo, Siti Aminah.')
    expect(renderMemberGreeting('Siti Aminah', 'google_ab12cd34')).not.toContain('google_ab12cd34')
    expect(renderMemberGreeting('', 'staf')).toContain('Halo, staf.')
    expect(renderMemberGreeting('   ', 'staf')).toContain('Halo, staf.')
    expect(renderMemberGreeting(undefined, 'staf')).toContain('Halo, staf.')
  })
})

describe('account names in audit log', () => {
  sqlTest('shows display_name when unique and falls back to username when blank or deleted', (sql) => {
    const googleId = addUser(sql, 'google_ab12cd34', 'Siti Aminah')
    const plainId = addUser(sql, 'bendahara', '')
    const blankId = addUser(sql, 'sekretaris', '   ')
    audit(sql, googleId, 'link.create', 'L1')
    audit(sql, plainId, 'link.update', 'L1')
    audit(sql, blankId, 'voucher.create', 'V1')
    sql.exec('INSERT INTO audit_log (at, admin_id, event, detail) VALUES (?, NULL, ?, ?)', Date.now(), 'settings.gate', 'deleted admin')

    const rows = listAudit(sql).data
    expect(rows.map(r => [r.event, r.admin_name])).toEqual([
      ['settings.gate', null],
      ['voucher.create', 'sekretaris'],
      ['link.update', 'bendahara'],
      ['link.create', 'Siti Aminah'],
    ])
  })

  sqlTest('disambiguates admins that share a name case-insensitively and across pages and event filters', (sql) => {
    const a1 = addUser(sql, 'google_111111', 'Budi')
    const a2 = addUser(sql, 'google_222222', 'budi')
    const a3 = addUser(sql, 'ahmad', '')
    const a4 = addUser(sql, 'google_333333', 'Ahmad')
    audit(sql, a1, 'link.create', '1')
    audit(sql, a2, 'voucher.create', '2')
    audit(sql, a3, 'link.create', '3')
    audit(sql, a4, 'voucher.create', '4')

    const page1 = listAudit(sql, { limit: 1, offset: 0 })
    expect(page1.data[0]?.admin_name).toBe('Ahmad (google_333333)')

    const filtered = listAudit(sql, { event: 'link.' })
    expect(filtered.total).toBe(2)
    expect(filtered.data.map(r => r.admin_name)).toEqual([
      'ahmad',
      'Budi (google_111111)',
    ])

    const all = listAudit(sql)
    expect(all.data.map(r => r.admin_name)).toEqual([
      'Ahmad (google_333333)',
      'ahmad',
      'budi (google_222222)',
      'Budi (google_111111)',
    ])
  })
})

// /app and /admin are two bundles that look like one app (`areas: 'combined'`): a router link from one to the other finds
// no page ("Halaman belum bisa dimuat."). Between them only a full page load works: `<a href>` or `window.location`.
import { describe, expect, it } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import Agent from './app/AgentPage'
import Inbox from './app/InboxPage'
import Overview from './app/Overview'
import { registry } from '@/features/settings/registry'
import { agentRegistry, TEAM_KEYS } from './agent/settings'
import type { SapabotStatus } from './contract'

const SOURCES = import.meta.glob<string>(['./**/*.{ts,tsx}', '!./**/*.test.ts'], { query: '?raw', import: 'default', eager: true })
const AREA = /^\.\/(?:routes\/)?(app|admin)\//
/** An address of the other area in any string, so that one kept in a variable or a list is found too. */
const crossings = (file: string, source: string) => {
  const other = AREA.exec(file)![1] === 'app' ? 'admin' : 'app'
  const address = new RegExp(`(.*)(["'\`])/${other}(?=["'\`/?#$])`, 'g')
  return source.split('\n').flatMap((line, i) => [...line.matchAll(address)]
    .filter(([, before]) => !/(?:\shref=\{?|window\.location\.(?:assign|replace)\()$/.test(before!))
    .map(() => `${file}:${i + 1}: ${line.trim()}`))
}

describe('links between /app and /admin', () => {
  it('load the whole page: a router link, a redirect, or an address in a variable does not', () => {
    const pages = Object.entries(SOURCES).filter(([file]) => AREA.test(file))
    expect(pages.length).toBeGreaterThan(20)
    expect(pages.flatMap(([file, source]) => crossings(file, source))).toEqual([])
  })

  it('are all in the folders that the test above reads', () => {
    expect(Object.entries(SOURCES).filter(([file, source]) => source.includes("'react-router-dom'") && !AREA.test(file)).map(([file]) => file)).toEqual([])
  })

  it.each([
    `<Link to="/admin/sapabot/costs">`, `<Link to={'/admin'}>`, '<Link to={`/admin/users?q=${q}`}>', `navigate('/admin/settings')`,
    `<Navigate to="/admin" replace />`, `const TABS = [{ to: '/admin/sapabot/channels' }]`, `<Step href="/admin">x</Step><Link to="/admin">`,
  ])('would be found: %s', line => expect(crossings('./app/X.tsx', line)).toHaveLength(1))

  it('leaves alone what works', () => {
    expect(crossings('./app/X.tsx', `<a href="/admin/users">\nrequest('/api/admin/users')\n<Link to="/app/kb">`)).toEqual([])
    expect(crossings('./routes/admin/x.tsx', `window.location.replace('/app')`)).toEqual([])
    expect(crossings('./routes/admin/x.tsx', `<Navigate to="/app" />`)).toHaveLength(1)
  })
})

describe('pages for the Pemilik only', () => {
  const status = (changes: Partial<SapabotStatus>) => ({
    botName: 'Sari', businessName: 'Toko', aiConfigured: true, autoReplies: 0, connectedChannels: 0, kbDocs: 0, catalogItems: 0, botPaused: false,
    telegramSilent: true, conversations: 0, leads: 0, openTickets: 0, monthSpentUsd: 0, monthlyBudgetUsd: 0, ...changes,
  })
  const render = (page: ComponentType, role: 'admin' | 'member') => {
    const client = new QueryClient()
    client.setQueryData(['sapabot', 'status'], status({}))
    const valueOf = (key: string) => (registry.settings[key as keyof typeof registry.settings] as { default?: string }).default
    client.setQueryData(['sapabot', 'agent-config'], { values: Object.fromEntries(TEAM_KEYS.map(key => [key, valueOf(key)])), aiReady: false, disabledTools: [], allTools: ['searchKb'] })
    if (role === 'admin') {
      client.setQueryData(['sapabot', 'agent-settings'], { settings: Object.fromEntries(Object.entries(agentRegistry.settings).map(([key, { type }]) =>
        [key, type === 'secret' ? { secret: true, configured: false } : { value: valueOf(key), isDefault: true }])) })
    }
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(Routes, null,
      createElement(Route, { element: createElement(Outlet, { context: { user: { role } } }) }, createElement(Route, { path: '*', element: createElement(page) }))))))
  }
  const linksOf = (page: ComponentType, role: 'admin' | 'member') => [...render(page, role).matchAll(/href="(\/admin[^"]*)"/g)].map(match => match[1])

  it('are linked for the Pemilik, and not for the Tim CS, who may not open them', () => {
    const channels = '/admin/sapabot/channels'
    expect([linksOf(Overview, 'admin'), linksOf(Overview, 'member')]).toEqual([[channels, channels, channels, '/admin/sapabot/costs'], []])
    expect([linksOf(Inbox, 'admin'), linksOf(Inbox, 'member')]).toEqual([[channels], []])
    expect([linksOf(Agent, 'admin'), linksOf(Agent, 'member')]).toEqual([[channels], []])
  })

  it('and Agen Saya can only be read by the Tim CS', () => {
    const buttons = (role: 'admin' | 'member') => [...render(Agent, role).matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(match => match[1]!.replace(/<[^>]*>/g, ''))
    expect(buttons('admin')).toEqual(['Jeda bot', 'Isi kunci AI', 'Ubah', 'Ubah', 'Ubah', 'Ubah', '', 'Kirim'])
    // Both work for them: the server lets the team pause the bot and try it.
    expect(buttons('member')).toEqual(['Jeda bot', 'Kirim'])
    expect(render(Agent, 'member')).toContain('AI belum siap')
    expect(render(Agent, 'member')).not.toMatch(/Kunci API|System prompt|Koneksi AI/)
  })
})

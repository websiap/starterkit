// /app and /admin are two bundles that look like one app (`areas: 'combined'`): a router link from one to the other finds
// no page ("Halaman belum bisa dimuat."). Between them only a full page load works: `<a href>` or `window.location`.
import { describe, expect, it } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom'
import Agent from './app/AgentPage'
import Campaigns from './app/CampaignsPage'
import Improvements from './app/ImprovementsPage'
import Insights from './app/InsightsPage'
import Kb from './app/KbPage'
import TestBot from './app/TestBotPage'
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
  type Role = 'admin' | 'member'
  const render = (page: ComponentType, role: Role, data: Record<string, unknown> = {}) => {
    const client = new QueryClient()
    client.setQueryData(['sapabot', 'status'], status({}))
    for (const [key, value] of Object.entries(data)) client.setQueryData(['sapabot', key], value)
    const valueOf = (key: string) => (registry.settings[key as keyof typeof registry.settings] as { default?: string }).default
    client.setQueryData(['sapabot', 'agent-config'], { values: Object.fromEntries(TEAM_KEYS.map(key => [key, valueOf(key)])), aiReady: false, disabledTools: [], allTools: ['searchKb'] })
    if (role === 'admin') {
      client.setQueryData(['sapabot', 'agent-settings'], { settings: Object.fromEntries(Object.entries(agentRegistry.settings).map(([key, { type }]) =>
        [key, type === 'secret' ? { secret: true, configured: false } : { value: valueOf(key), isDefault: true }])) })
    }
    return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(Routes, null,
      createElement(Route, { element: createElement(Outlet, { context: { user: { role } } }) }, createElement(Route, { path: '*', element: createElement(page) }))))))
  }
  const linksOf = (page: ComponentType, role: Role) => [...render(page, role).matchAll(/href="(\/admin[^"]*)"/g)].map(match => match[1])

  it('are linked for the Pemilik, and not for the Tim CS, who may not open them', () => {
    const channels = '/admin/sapabot/channels'
    expect([linksOf(Overview, 'admin'), linksOf(Overview, 'member')]).toEqual([[channels, channels, channels, '/admin/sapabot/costs'], []])
    expect([linksOf(Inbox, 'admin'), linksOf(Inbox, 'member')]).toEqual([[channels], []])
    expect([linksOf(Agent, 'admin'), linksOf(Agent, 'member')]).toEqual([[channels], []])
  })

  const buttonsOf = (page: ComponentType, role: Role, data?: Record<string, unknown>) =>
    [...render(page, role, data).matchAll(/<button([^>]*)>(.*?)<\/button>/g)].map(([, attributes, content]) => content!.replace(/<[^>]*>/g, '') || /aria-label="([^"]*)"/.exec(attributes!)?.[1] || '')

  it('and the Tim CS sees no control that the server refuses it', () => {
    const night = { nightlyAnalysis: false, noAi: null }
    const improvements = { improvements: { ...night, nightlyHourWib: 2, nextNightlyAt: null, autonomy: 'manual', lessons: ['Sapa dulu.'], suggestions: [{ id: '1', kind: 'leccion', title: 'Sebut jam buka.', payload: {}, status: 'proposed' }] } }
    expect(buttonsOf(Improvements, 'admin', improvements)).toEqual(['Cari perbaikan sekarang', '', 'Manual', 'Kopilot', 'Hapus aturan', 'Terapkan', 'Abaikan'])
    expect(buttonsOf(Improvements, 'member', improvements)).toEqual([])
    for (const text of ['Sapa dulu.', 'Sebut jam buka.', 'Menunggu Pemilik']) expect(render(Improvements, 'member', improvements)).toContain(text)

    const insights = { insights: { ...night, items: [], pending: 3 } }
    expect(buttonsOf(Insights, 'admin', insights)).toEqual(['Analisis sekarang (3)'])
    expect(buttonsOf(Insights, 'member', insights)).toEqual([])
    for (const [page, data] of [[Insights, insights], [Improvements, { improvements: { ...improvements.improvements, suggestions: [] } }]] as const) expect(render(page, 'member', data)).not.toMatch(/Tekan|Tombol|Anda/)

    const campaigns = { campaigns: { segments: [], sentLast24h: 1, dailyCap: 250, recent: [{ campaign_key: 'promo', sent: 1, failed: 1, uncertain: 0, last_sent_at: 1, problems: [
      { conversation_id: 'c1', display_name: 'Budi', channel: 'telegram', channel_user_id: '1', error: 'kata kanal', problem: 'Alasannya.', uncertain: false },
    ] }] } }
    expect(buttonsOf(Campaigns, 'admin', campaigns)).toEqual(['Ubah batas', 'Kirim Kampanye'])
    expect(buttonsOf(Campaigns, 'member', campaigns)).toEqual([])
    expect(render(Campaigns, 'member', campaigns)).not.toContain('<form')
    for (const text of ['promo', '1 / 250 pesan', '1 gagal', 'Budi', 'Alasannya.', 'kata kanal', '/app/inbox?c=c1']) expect(render(Campaigns, 'member', campaigns)).toContain(text)
    expect(['admin', 'member'].map(role => render(Campaigns, role as Role, campaigns).includes('Untuk mencoba lagi yang gagal'))).toEqual([true, false])

    const kb = { kb: { docs: [], semantic: { enabled: true, totalChunks: 1, indexedChunks: 1 } } }
    expect(buttonsOf(Kb, 'admin', kb)).toEqual(['Impor dari Web', 'Tambah Dokumen', 'Matikan', 'Bangun ulang', 'Tambah Dokumen Pertama'])
    expect(buttonsOf(Kb, 'member', kb)).toEqual(['Impor dari Web', 'Tambah Dokumen', 'Tambah Dokumen Pertama'])
    for (const text of ['1 dari 1 potongan siap', 'Hanya Pemilik yang bisa mengaturnya.']) expect(render(Kb, 'member', kb)).toContain(text)
  })

  it('and a first step that only the Pemilik can take leads the Tim CS nowhere', () => {
    const steps = (role: Role) => [...render(Overview, role, { status: status({ aiConfigured: false }) }).matchAll(/href="([^"]*)"(?:(?!<\/a>).)*>\d\. /g)].map(match => match[1])
    expect(steps('admin')).toEqual(['/app/agent?atur=koneksi', '/app/kb', '/admin/sapabot/channels'])
    expect(steps('member')).toEqual(['/app/kb'])
  })

  it('and Agen Saya can only be read by the Tim CS', () => {
    const buttons = (role: Role) => buttonsOf(Agent, role)
    expect(buttons('admin')).toEqual(['Jeda bot', 'Ubah', 'Ubah', 'Ubah', 'Ubah', ''])
    expect(buttons('member')).toEqual(['Jeda bot'])
    expect(render(Agent, 'member')).toContain('AI belum siap')
    expect(render(Agent, 'member')).not.toMatch(/Kunci API|System prompt|Koneksi AI/)
  })
  it('and Uji Bot is a tab for both, which says that the AI is not ready and shows only the Pemilik the way to its key', () => {
    const noKey = { status: status({ aiConfigured: false }) }, key = '/app/agent?atur=koneksi'
    for (const page of [Agent, TestBot]) for (const role of ['admin', 'member'] as const) {
      const html = render(page, role, noKey)
      for (const tab of ['/app/agent', '/app/agent/uji']) expect(html).toContain(`href="${tab}"`)
      expect(html).toContain('AI belum siap')
      expect(html.includes(`href="${key}"`)).toBe(role === 'admin')
      expect(html.includes('Minta Pemilik mengisinya.')).toBe(role === 'member')
    }
    expect(buttonsOf(TestBot, 'member', noKey)).toEqual(['Kirim'])
    expect(render(TestBot, 'admin')).toContain('karena batas biaya bulan ini tercapai')
  })
})

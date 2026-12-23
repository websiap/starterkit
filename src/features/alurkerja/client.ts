import {
  BarChart3,
  CheckSquare,
  Database,
  FileText,
  FolderKanban,
  History,
  LayoutDashboard,
  PlayCircle,
  Webhook,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { ORG_ROLE_LABELS, type GlobalSearchPayload, type OrgMembership } from './contract'
import NotificationBell from './app/NotificationBell'
import R2BackupNote from './app/R2BackupNote'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'

const GUEST_HIDDEN_PATHS = new Set([
  '/app/mcp',
  '/app/library',
  '/app/pages',
  '/app/datasets',
  '/app/reports',
])

/** Schedules, forms, and triggers are for those who may build workflows. */
const BUILDER_PATHS = new Set(['/app/automations'])

const SEARCH_META = {
  workflow: { group: 'Alur Kerja', icon: FolderKanban },
  page: { group: 'Halaman SOP', icon: FileText },
  run: { group: 'Eksekusi', icon: PlayCircle },
  dataset: { group: 'Data Set', icon: Database },
} as const

let currentMembership: OrgMembership | null = null

/** Exposed for unit tests to verify role labels and guest navigation filtering without a DOM fetch. */
export function setSessionMembership(membership: OrgMembership | null): void {
  currentMembership = membership
}

export function getSessionMembership(): OrgMembership | null {
  return currentMembership
}

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Tugas Saya', icon: CheckSquare, order: 0, group: 'Pekerjaan' },
    { area: 'app', path: '/app/runs', label: 'Eksekusi', icon: PlayCircle, order: 5, group: 'Pekerjaan' },
    { area: 'app', path: '/app/reports', label: 'Laporan', icon: BarChart3, order: 10, group: 'Pekerjaan' },
    { area: 'app', path: '/app/library', label: 'Pustaka', icon: FolderKanban, order: 20, group: 'SOP & Referensi' },
    { area: 'app', path: '/app/pages', label: 'Halaman SOP', icon: FileText, order: 25, group: 'SOP & Referensi' },
    { area: 'app', path: '/app/datasets', label: 'Data Set', icon: Database, order: 30, group: 'SOP & Referensi' },
    { area: 'app', path: '/app/automations', label: 'Otomasi', icon: Zap, order: 35, group: 'Integrasi' },
    { area: 'admin', path: '/admin', label: 'Ringkasan', icon: LayoutDashboard, order: 0, group: 'Organisasi' },
    { area: 'admin', path: '/admin/org', label: 'Peran & Grup', icon: ShieldCheck, order: 15, group: 'Organisasi' },
    { area: 'admin', path: '/admin/activity', label: 'Log Aktivitas', icon: History, order: 20, group: 'Organisasi' },
    { area: 'admin', path: '/admin/integrations', label: 'API & Telegram', icon: Webhook, order: 35, group: 'Integrasi' },
  ],
  header: {
    app: NotificationBell,
  },
  backupNote: R2BackupNote,
  commands: [
    { id: 'alurkerja.mywork', area: 'app', label: 'Buka Tugas Saya', keywords: ['tugas', 'checklist'], icon: CheckSquare, href: '/app' },
    { id: 'alurkerja.library', area: 'app', label: 'Buka Pustaka Alur Kerja', keywords: ['workflow', 'sop', 'template'], icon: FolderKanban, href: '/app/library' },
    { id: 'alurkerja.pages', area: 'app', label: 'Buka Halaman SOP', keywords: ['dokumen', 'kebijakan', 'page'], icon: FileText, href: '/app/pages' },
    { id: 'alurkerja.datasets', area: 'app', label: 'Buka Data Set', keywords: ['tabel', 'csv', 'lookup'], icon: Database, href: '/app/datasets' },
    { id: 'alurkerja.reports', area: 'app', label: 'Buka Laporan & Ekspor CSV', keywords: ['laporan', 'report', 'csv'], icon: BarChart3, href: '/app/reports' },
    { id: 'alurkerja.integrations', area: 'admin', label: 'Buka API, Webhook & Telegram', keywords: ['api', 'webhook', 'telegram', 'bot', 'kunci', 'integrasi'], icon: Webhook, href: '/admin/integrations', role: 'admin' },
    { id: 'alurkerja.activity', area: 'admin', label: 'Buka Log Aktivitas', keywords: ['audit', 'log'], icon: History, href: '/admin/activity', role: 'admin' },
  ],
  search: async (query) => {
    const res = await request<GlobalSearchPayload>(`/api/alurkerja/search?${new URLSearchParams({ q: query })}`)
    return res.items.map((item) => {
      const meta = SEARCH_META[item.kind]
      return {
        id: item.id,
        label: item.label,
        description: item.description,
        group: meta.group,
        href: item.href,
        icon: meta.icon,
      }
    })
  },
  async session(user) {
    if (!user) {
      currentMembership = null
      return
    }
    try {
      const res = await fetch('/api/alurkerja/me', { credentials: 'same-origin' })
      if (!res.ok) {
        currentMembership = null
        return
      }
      currentMembership = await res.json<OrgMembership>()
    } catch {
      // Keep the shell usable on transient errors; server endpoints enforce authorization.
      currentMembership = null
    }
  },
  roleLabel(user) {
    if (currentMembership && currentMembership.userId === user.id) {
      return ORG_ROLE_LABELS[currentMembership.orgRole]
    }
    if (user.role === 'admin') return ORG_ROLE_LABELS.admin
    return null
  },
  navVisible(user, path) {
    if (user.role === 'admin') return true
    const role = currentMembership?.userId === user.id ? currentMembership.orgRole : null
    if (BUILDER_PATHS.has(path)) return role === 'admin' || role === 'builder'
    return role !== 'guest' || !GUEST_HIDDEN_PATHS.has(path)
  },
  async logout(_user, next) {
    const done = await next()
    if (done) currentMembership = null
    return done
  },
})

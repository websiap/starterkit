import { CheckSquare, FileText, FolderKanban, LayoutDashboard, PlayCircle, ShieldCheck } from 'lucide-react'
import { ORG_ROLE_LABELS, type OrgMembership } from './contract'
import { defineClient } from '@/ui/pages'

const GUEST_HIDDEN_PATHS = new Set(['/app/mcp', '/app/library', '/app/pages'])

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
    { area: 'app', path: '/app', label: 'Tugas Saya', icon: CheckSquare, order: 0 },
    { area: 'app', path: '/app/library', label: 'Pustaka', icon: FolderKanban, order: 10 },
    { area: 'app', path: '/app/pages', label: 'Halaman SOP', icon: FileText, order: 15 },
    { area: 'app', path: '/app/runs', label: 'Eksekusi', icon: PlayCircle, order: 20 },
    { area: 'admin', path: '/admin', label: 'Ringkasan', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/org', label: 'Peran & Grup', icon: ShieldCheck, order: 15 },
  ],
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
    if (currentMembership && currentMembership.userId === user.id && currentMembership.orgRole === 'guest') {
      return !GUEST_HIDDEN_PATHS.has(path)
    }
    return true
  },
  async logout(_user, next) {
    const done = await next()
    if (done) currentMembership = null
    return done
  },
})

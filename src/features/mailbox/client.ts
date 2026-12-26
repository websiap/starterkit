import { AtSign, BookOpen, Inbox, Mail, Tag } from 'lucide-react'
import type { EmailPage } from '@/features/mailbox/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'
import { BackupNote } from './admin/BackupNote'
import { startLive, stopLive } from './app/live-client'

export default defineClient({
  nav: [
    { area: 'app', path: '/app/mail', label: 'Email', icon: Inbox, order: 10 },
    { area: 'app', path: '/app/labels', label: 'Label', icon: Tag, order: 15 },
    { area: 'admin', path: '/admin/aliases', label: 'Alamat', icon: AtSign, order: 50 },
    { area: 'admin', path: '/admin/email', label: 'Panduan Email', icon: BookOpen, order: 60 },
  ],
  backupNote: BackupNote,
  // Live updates while signed in to the app.
  session: (user, area) => { if (user && area === 'app') startLive(); else stopLive() },
  logout: async (_user, next) => {
    const done = await next()
    if (done) stopLive()
    return done
  },
  // The command palette (Ctrl/⌘+K): mail found by sender, subject, or text, as the user types.
  search: async (query, area) => {
    if (area !== 'app' || query.trim().length < 2) return []
    const page = await request<EmailPage>(`/api/mailbox/emails?${new URLSearchParams({ q: query.trim() })}`)
    return page.items.slice(0, 5).map(email => ({
      id: email.id, label: email.subject || '(tanpa subjek)', description: email.from_name || email.from_address, group: 'Email', icon: Mail,
      href: `/app/mail?${new URLSearchParams({ q: query.trim(), m: email.id })}`,
    }))
  },
})

import { ChartColumn, Home, Link2, Plus, QrCode } from 'lucide-react'
import type { ListPage } from '@/features/list/contract'
import type { Link } from '@/features/pintaslink/contract'
import { defineClient } from '@/ui/pages'
import { request } from '@/ui/shared'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/links', label: 'Link', icon: Link2, order: 10 },
    { area: 'app', path: '/app/qr', label: 'QR Code', icon: QrCode, order: 20 },
    { area: 'app', path: '/app/analytics', label: 'Analytics', icon: ChartColumn, order: 30 },
  ],
  commands: [
    { id: 'pintaslink.new', area: 'app', label: 'Link baru', keywords: ['pendekkan', 'buat', 'shorten'], icon: Plus, href: '/app/links?baru=1' },
  ],
  search: async (query) => {
    const page = await request<ListPage<Link>>(`/api/pintaslink/links?${new URLSearchParams({ q: query, size: '5', state: 'active,archived,off' })}`)
    return page.items.map((link) => ({ id: String(link.id), label: link.title, description: `/${link.code}`, group: 'Link', href: `/app/links/${link.id}`, icon: Link2 }))
  },
})

import { BarChart3, ShieldCheck, BadgeCheck, Building2, CodeXml, HandCoins, Home, ListTodo, Megaphone, MessageCircle, TimerReset, Upload, UserRound, Users, UsersRound } from 'lucide-react'
import type { AuthUser } from '@/features/auth/contract'
import { defineClient } from '@/ui/pages'

// Whether the signed-in member is CS, from /api/akun/peran (CS lives in donations_staff, not in the account's role).
// Null while unknown (the request failed): the Operasional entries then show, and the pages check access themselves.
let cs: boolean | null = null
// Whether that CS may mark donations paid: the donation queue is theirs only then (the API answers others 403).
let canMarkPaid: boolean | null = null
const operator = (user: AuthUser) => user.role === 'admin' || cs !== false
const settler = (user: AuthUser) => user.role === 'admin' || (cs !== false && canMarkPaid !== false)
const admin = (user: AuthUser) => user.role === 'admin'

export default defineClient({
  session: async (user) => {
    cs = null
    canMarkPaid = null
    if (!user || user.role === 'admin') return
    try {
      const response = await fetch('/api/akun/peran', { credentials: 'same-origin' })
      if (response.ok) {
        const roles = (await response.json()) as { cs: { canMarkPaid: boolean } | null }
        cs = roles.cs !== null
        canMarkPaid = roles.cs?.canMarkPaid ?? false
      }
    } catch { /* offline: leave it unknown */ }
  },
  // Combined areas: the /app entries come first, then the admin's. Groups appear in the order of their first entry,
  // so "Menu" (Beranda, Profil) and "Operasional" lead. /admin (a greeting only) has no entry: Beranda is the home.
  // Ungrouped /admin entries sit under the starter's "Pengelolaan" with Pengguna (10), Pengaturan (80) and Backup (90).
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/akun', label: 'Profil & verifikasi', icon: UserRound, order: 1 },
    { area: 'app', path: '/app/operasional/donasi', label: 'Donasi masuk', icon: HandCoins, order: 90, group: 'Operasional', visible: settler },
    { area: 'app', path: '/app/operasional/tugas', label: 'Tindak lanjut', icon: ListTodo, order: 91, group: 'Operasional', visible: operator },
    { area: 'app', path: '/app/operasional/kontak', label: 'Kontak & grup', icon: Users, order: 92, group: 'Operasional', visible: operator },
    { area: 'app', path: '/app/operasional/nomor', label: 'Verifikasi nomor', icon: MessageCircle, order: 93, group: 'Operasional', visible: operator },
    { area: 'app', path: '/app/operasional/laporan', label: 'Laporan', icon: BarChart3, order: 94, group: 'Operasional', visible: operator },
    { area: 'app', path: '/app/operasional/pekerjaan', label: 'Antrean kerja', icon: TimerReset, order: 95, group: 'Operasional', visible: admin },
    { area: 'admin', path: '/admin/kampanye', label: 'Kampanye', icon: Megaphone, order: 1, group: 'Kampanye' },
    { area: 'admin', path: '/admin/verifikasi', label: 'Verifikasi identitas', icon: BadgeCheck, order: 2, group: 'Kampanye' },
    { area: 'admin', path: '/admin/anggota', label: 'Anggota', icon: UsersRound, order: 3, group: 'Kampanye' },
    { area: 'admin', path: '/admin/pembayaran', label: 'Pembayaran', icon: Building2, order: 17 },
    { area: 'admin', path: '/admin/impor', label: 'Impor & ekspor', icon: Upload, order: 18 },
    { area: 'admin', path: '/admin/embed', label: 'Embed & daftar', icon: CodeXml, order: 19 },
    { area: 'admin', path: '/admin/keamanan', label: 'Keamanan', icon: ShieldCheck, order: 20 },
  ],
})

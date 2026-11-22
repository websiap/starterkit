import { BarChart3, ShieldCheck, BadgeCheck, Building2, CodeXml, HandCoins, Home, LayoutDashboard, ListTodo, Megaphone, MessageCircle, TimerReset, Upload, UserRound, Users, UsersRound } from 'lucide-react'
import { defineClient } from '@/ui/pages'

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/akun', label: 'Profil & verifikasi', icon: UserRound, order: 90 },
    { area: 'app', path: '/app/operasional/nomor', label: 'Verifikasi nomor', icon: MessageCircle, order: 91 },
    { area: 'app', path: '/app/operasional/donasi', label: 'Donasi masuk', icon: HandCoins, order: 92 },
    { area: 'app', path: '/app/operasional/kontak', label: 'Kontak & grup', icon: Users, order: 93 },
    { area: 'app', path: '/app/operasional/tugas', label: 'Tindak lanjut', icon: ListTodo, order: 94 },
    { area: 'app', path: '/app/operasional/laporan', label: 'Laporan', icon: BarChart3, order: 96 },
    { area: 'admin', path: '/admin', label: 'Dashboard', icon: LayoutDashboard, order: 0 },
    { area: 'admin', path: '/admin/kampanye', label: 'Kampanye', icon: Megaphone, order: 10 },
    { area: 'admin', path: '/admin/anggota', label: 'Anggota', icon: UsersRound, order: 15 },
    { area: 'admin', path: '/admin/verifikasi', label: 'Verifikasi', icon: BadgeCheck, order: 16 },
    { area: 'admin', path: '/admin/pembayaran', label: 'Pembayaran', icon: Building2, order: 17 },
    { area: 'admin', path: '/admin/impor', label: 'Impor & ekspor', icon: Upload, order: 18 },
    { area: 'admin', path: '/admin/embed', label: 'Embed & daftar', icon: CodeXml, order: 19 },
    { area: 'admin', path: '/admin/keamanan', label: 'Keamanan', icon: ShieldCheck, order: 20 },
    { area: 'app', path: '/app/operasional/pekerjaan', label: 'Antrean kerja', icon: TimerReset, order: 95 },
  ],
})

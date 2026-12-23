import { BookOpen, CalendarDays, FileCheck, FileText, History, Home, House, Link2, Mail, Megaphone, Moon, Send, UserCog, Wallet } from 'lucide-react'
import { defineClient } from '@/ui/pages'
import { ROLE_LABEL, type Area } from './contract'
import { BackupNote } from './app/BackupNote'
import { loadMe, roleNow, seesNow } from './app/me'

const sees = (area: Area) => () => seesNow(area)

export default defineClient({
  nav: [
    { area: 'app', path: '/app', label: 'Beranda', icon: Home, order: 0 },
    { area: 'app', path: '/app/iuran', label: 'Iuran', icon: Wallet, order: 10, visible: sees('dues') },
    { area: 'app', path: '/app/tagihan', label: 'Tagihan', icon: Send, order: 11, visible: sees('dues') },
    { area: 'app', path: '/app/bukti', label: 'Bukti transfer', icon: FileCheck, order: 12, visible: sees('proofs') },
    { area: 'app', path: '/app/kas', label: 'Kas', icon: BookOpen, order: 13, visible: sees('cash') },
    { area: 'app', path: '/app/laporan', label: 'Laporan', icon: FileText, order: 14, visible: sees('cash') },
    { area: 'app', path: '/app/rumah', label: 'Rumah', icon: House, order: 30, visible: sees('houses') },
    { area: 'app', path: '/app/pengumuman', label: 'Pengumuman', icon: Megaphone, order: 31, visible: sees('news') },
    { area: 'app', path: '/app/kegiatan', label: 'Kegiatan', icon: CalendarDays, order: 32, visible: sees('news') },
    { area: 'app', path: '/app/surat', label: 'Surat', icon: Mail, order: 33, visible: sees('letters') },
    { area: 'app', path: '/app/ronda', label: 'Ronda', icon: Moon, order: 34, visible: sees('ronda') },
    { area: 'app', path: '/app/riwayat', label: 'Riwayat', icon: History, order: 90, group: 'Pengelolaan', visible: sees('history') },
    { area: 'admin', path: '/admin/pengurus', label: 'Pengurus', icon: UserCog, order: 1 },
    { area: 'admin', path: '/admin/link', label: 'Link warga', icon: Link2, order: 2 },
  ],
  session: (user) => loadMe(user !== null),
  backupNote: BackupNote,
  // The sidebar and the profile name the officer's role instead of the account's admin/member.
  roleLabel: () => { const role = roleNow(); return role ? ROLE_LABEL[role] : null },
})

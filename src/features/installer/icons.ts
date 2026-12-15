// The icons an admin may give an app (Q17 of the installer's plan), shared by the SPA and the server-rendered landing
// page. Each is a Lucide icon; its SVG nodes are read from the icon module, so both sides draw the same shape.
import * as appWindow from 'lucide-react/icons/app-window'
import * as banknote from 'lucide-react/icons/banknote'
import * as bookOpen from 'lucide-react/icons/book-open'
import * as calendarCheck from 'lucide-react/icons/calendar-check'
import * as clipboardList from 'lucide-react/icons/clipboard-list'
import * as graduationCap from 'lucide-react/icons/graduation-cap'
import * as handHeart from 'lucide-react/icons/hand-heart'
import * as handCoins from 'lucide-react/icons/hand-coins'
import * as heartPulse from 'lucide-react/icons/heart-pulse'
import * as house from 'lucide-react/icons/house'
import * as messageSquare from 'lucide-react/icons/message-square'
import * as newspaper from 'lucide-react/icons/newspaper'
import * as notebookPen from 'lucide-react/icons/notebook-pen'
import * as qrCode from 'lucide-react/icons/qr-code'
import * as star from 'lucide-react/icons/star'
import * as store from 'lucide-react/icons/store'
import * as tag from 'lucide-react/icons/tag'
import * as users from 'lucide-react/icons/users'
import * as user from 'lucide-react/icons/user'
import * as utensils from 'lucide-react/icons/utensils-crossed'
import * as wallet from 'lucide-react/icons/wallet'

export type IconNode = [string, Record<string, string>][]

/** The SVG nodes of a Lucide icon module (`import * as x from 'lucide-react/icons/x'`). */
export const nodes = (module: unknown) => (module as { __iconData: { node: IconNode } }).__iconData.node

/** Icon key → its label in the admin's picker and its SVG nodes (24×24, stroked). */
export const APP_ICONS = {
  'app-window': { label: 'Aplikasi', node: nodes(appWindow) },
  house: { label: 'Keluarga', node: nodes(house) },
  user: { label: 'Pribadi', node: nodes(user) },
  wallet: { label: 'Dompet', node: nodes(wallet) },
  'hand-coins': { label: 'Iuran', node: nodes(handCoins) },
  store: { label: 'Toko', node: nodes(store) },
  utensils: { label: 'Restoran', node: nodes(utensils) },
  banknote: { label: 'Keuangan', node: nodes(banknote) },
  'qr-code': { label: 'QR', node: nodes(qrCode) },
  'calendar-check': { label: 'Absensi', node: nodes(calendarCheck) },
  'clipboard-list': { label: 'Daftar', node: nodes(clipboardList) },
  users: { label: 'Anggota', node: nodes(users) },
  'hand-heart': { label: 'Donasi', node: nodes(handHeart) },
  'heart-pulse': { label: 'Kesehatan', node: nodes(heartPulse) },
  'graduation-cap': { label: 'Sekolah', node: nodes(graduationCap) },
  'book-open': { label: 'Bacaan', node: nodes(bookOpen) },
  newspaper: { label: 'Berita', node: nodes(newspaper) },
  'notebook-pen': { label: 'Catatan', node: nodes(notebookPen) },
  'message-square': { label: 'Pesan', node: nodes(messageSquare) },
  star: { label: 'Ulasan', node: nodes(star) },
  tag: { label: 'Tag', node: nodes(tag) },
} satisfies Record<string, { label: string; node: IconNode }>

export type AppIconKey = keyof typeof APP_ICONS
export const DEFAULT_ICON: AppIconKey = 'app-window'
export const DEFAULT_TAG_ICON: AppIconKey = 'tag'
export const isAppIcon = (value: unknown): value is AppIconKey => typeof value === 'string' && Object.hasOwn(APP_ICONS, value)

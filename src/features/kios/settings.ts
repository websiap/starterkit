// Store settings. Payment settings are edited on /admin/settings/payment (hidden here); the time zone on the starter's
// settings page. Pure: the admin bundle and the Durable Object both import this file.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

export const TIMEZONES = [
  { value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' },
  { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' },
  { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' },
]

const declaration = defineSettings({
  sections: [{ id: 'kios', title: 'Toko', description: 'Pengaturan umum toko.', order: 50 }],
  settings: {
    'kios.timezone': {
      section: 'kios', type: 'select', label: 'Zona waktu', default: 'Asia/Jakarta', options: TIMEZONES,
      description: 'Dipakai untuk nomor pesanan, tanggal pesanan, dan statistik.',
    },
    'kios.uniqueCode': { section: 'kios', type: 'boolean', label: 'Kode unik transfer', default: true, hidden: true },
    'kios.expiryHours': { section: 'kios', type: 'number', label: 'Batas waktu bayar (jam)', default: 24, min: 1, max: 168, integer: true, hidden: true },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

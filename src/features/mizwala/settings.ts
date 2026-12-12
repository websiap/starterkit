// Mizwala's settings (docs/mizwala/SPEC.md). All public: the TV page reads them embedded in the page, and a mosque's
// location and prayer settings are no secret. Pure: no React, Hono, database, or astronomy imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { METHODS } from './lib/methods'

const correction = (name: string) => ({
  section: 'sholat', type: 'number', label: `Koreksi ${name} (menit)`, default: 0, min: -30, max: 30, integer: true, public: true,
}) as const

const declaration = defineSettings({
  sections: [{ id: 'sholat', title: 'Waktu sholat', description: 'Lokasi masjid dan cara menghitung jadwal. Dihitung di TV, jadi tetap jalan tanpa internet.', order: 20 }],
  settings: {
    'mizwala.address': {
      section: 'site', type: 'text', label: 'Alamat masjid', description: 'Tampil di bawah nama masjid pada layar TV.', default: '', maxLength: 120, public: true,
    },
    'mizwala.latitude': {
      section: 'sholat', type: 'number', label: 'Lintang (latitude)', description: 'Contoh Jakarta: -6.1754. Isi lewat halaman Waktu sholat (tombol GPS).', default: -6.1754, min: -90, max: 90, public: true,
    },
    'mizwala.longitude': {
      section: 'sholat', type: 'number', label: 'Bujur (longitude)', description: 'Contoh Jakarta: 106.8272.', default: 106.8272, min: -180, max: 180, public: true,
    },
    'mizwala.utcOffset': {
      section: 'sholat', type: 'select', label: 'Zona waktu', default: '420', public: true,
      options: [{ value: '420', label: 'WIB (UTC+7)' }, { value: '480', label: 'WITA (UTC+8)' }, { value: '540', label: 'WIT (UTC+9)' }],
    },
    'mizwala.method': {
      section: 'sholat', type: 'select', label: 'Metode hisab', default: 'kemenag', public: true, options: METHODS.map(({ value, label }) => ({ value, label })),
    },
    'mizwala.ihtiyat': {
      section: 'sholat', type: 'number', label: 'Ihtiyat (menit)', description: 'Menit pengaman: ditambahkan ke tiap waktu sholat, dikurangkan dari Terbit.', default: 2, min: 0, max: 10, integer: true, public: true,
    },
    'mizwala.correctSubuh': correction('Subuh'),
    'mizwala.correctDzuhur': correction('Dzuhur'),
    'mizwala.correctAshar': correction('Ashar'),
    'mizwala.correctMaghrib': correction('Maghrib'),
    'mizwala.correctIsya': correction('Isya'),
    'mizwala.showImsak': { section: 'sholat', type: 'boolean', label: 'Tampilkan Imsak', default: true, public: true },
    'mizwala.showTerbit': { section: 'sholat', type: 'boolean', label: 'Tampilkan Terbit', default: true, public: true },
    'mizwala.hijriCorrection': {
      section: 'sholat', type: 'number', label: 'Koreksi tanggal Hijriah (hari)', description: 'Geser semua tanggal Hijriah. Awal bulan hasil sidang isbat diatur di halaman Waktu sholat.', default: 0, min: -2, max: 2, integer: true, public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

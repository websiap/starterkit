// The CMS options an admin may change.
import { DEFAULT_FOOTER, FONTS, TIME_ZONES, checkColor, checkEmail, checkSocial, checkWhatsapp } from '@/features/cms/site/look'
import { defineSettings, type ValuesOf } from '@/features/settings/define'

/** A field of the "Tampilan" screen: public, and saved there rather than on the settings page. */
const look = (label: string, validate?: (value: string) => string | null, maxLength = 200) =>
  ({ section: 'cms-look', type: 'text', label, default: '', maxLength, public: true, hidden: true, validate }) as const
const area = (label: string, fallback: string, maxLength: number) =>
  ({ section: 'cms-look', type: 'textarea', label, default: fallback, maxLength, public: true, hidden: true }) as const

const declaration = defineSettings({
  sections: [
    { id: 'cms-time', title: 'Waktu', order: 5 },
    { id: 'cms-look', title: 'Tampilan', order: 20 },
    { id: 'cms', title: 'Untuk pengembang', description: 'Layar teknis di balik isi situs.', order: 90 },
  ],
  settings: {
    'cms.timeZone': {
      section: 'cms-time',
      type: 'select',
      label: 'Zona waktu',
      description: 'Menentukan tanggal terbit yang dilihat pengunjung dan waktu di riwayat.',
      default: 'Asia/Jakarta',
      public: true,
      options: Object.entries(TIME_ZONES).map(([value, zone]) => ({ value, label: zone.label })),
    },
    'cms.accent': look('Warna utama', checkColor),
    'cms.font': { section: 'cms-look', type: 'select', label: 'Huruf', default: '', options: FONTS, public: true, hidden: true },
    'cms.footerText': area('Teks bagian bawah', DEFAULT_FOOTER, 500),
    'cms.whatsapp': look('Nomor WhatsApp', checkWhatsapp),
    'cms.email': look('Email', checkEmail),
    'cms.address': area('Alamat', '', 300),
    'cms.instagram': look('Instagram', checkSocial),
    'cms.facebook': look('Facebook', checkSocial),
    'cms.tiktok': look('TikTok', checkSocial),
    'cms.advanced': {
      section: 'cms',
      type: 'boolean',
      label: 'Mode lanjutan',
      description: 'Menampilkan Tipe konten, Template, dan Migrasi skema di menu. Hanya menyembunyikan atau menampilkan layar, tidak mengubah hak siapa pun.',
      default: false,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

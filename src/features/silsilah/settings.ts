// Settings of the family tree (admin only, /admin/settings). Pure: no React, Hono, database, or cloudflare imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

export const TERMINOLOGY_OPTIONS = [
  { value: 'id', label: 'Indonesia' },
  { value: 'jv-yogyakarta', label: 'Jawa (Yogyakarta)' },
  { value: 'jv-east-java', label: 'Jawa (Jawa Timur)' },
  { value: 'jv-cirebon', label: 'Cirebon' },
  { value: 'su-priangan', label: 'Sunda (Priangan)' },
  { value: 'bbc-toba', label: 'Batak Toba' },
  { value: 'btx-karo', label: 'Batak Karo' },
  { value: 'btm-mandailing', label: 'Batak Mandailing' },
  { value: 'akb-angkola', label: 'Batak Angkola' },
  { value: 'bts-simalungun', label: 'Batak Simalungun' },
  { value: 'btd-pakpak', label: 'Batak Pakpak' },
]

const declaration = defineSettings({
  sections: [{ id: 'silsilah', title: 'Silsilah', description: 'Pohon keluarga.', order: 200 }],
  settings: {
    'silsilah.title': {
      section: 'silsilah',
      type: 'text',
      label: 'Judul silsilah',
      description: 'Tampil di menu, halaman depan, dan nama berkas ekspor.',
      default: 'Silsilah Keluarga',
      required: true,
      maxLength: 80,
      public: true,
    },
    'silsilah.terminology': {
      section: 'silsilah',
      type: 'select',
      label: 'Istilah kekerabatan bawaan',
      description: 'Setiap anggota bisa memilih istilah lain di lembar Tampilan pohon.',
      default: 'id',
      options: TERMINOLOGY_OPTIONS,
      public: true,
    },
    'silsilah.hideLivingDetails': {
      section: 'silsilah',
      type: 'boolean',
      label: 'Sembunyikan data orang yang masih hidup',
      description: 'Anggota yang hanya bisa melihat tidak melihat tanggal lahir, alamat, dan catatan orang yang masih hidup. Ini tidak berlaku untuk tautan baca-saja, yang diatur sendiri di halaman Anggota.',
      default: false,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

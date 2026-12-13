import { defineSettings, type ValuesOf } from '@/features/settings/define'

export const DEFAULT_QCF_FONT_BASE_URL = 'https://verses.quran.foundation/fonts/quran/hafs/v2/woff2'
export const DEFAULT_SOURCE_CREDIT = 'Terjemah Kemenag RI'

const declaration = defineSettings({
  sections: [
    {
      id: 'sebarayat',
      title: 'SebarAyat',
      description: 'Pengaturan editor gambar & video ayat Al-Qur’an.',
      order: 10,
    },
  ],
  settings: {
    'sebarayat.qcfFontBaseUrl': {
      section: 'sebarayat',
      type: 'text',
      label: 'URL dasar font QCF v2',
      description: 'Alamat folder file p1.woff2–p604.woff2 (harus mendukung CORS). Kosongkan atau ubah ke mirror/R2 sendiri bila perlu.',
      default: DEFAULT_QCF_FONT_BASE_URL,
      required: true,
      maxLength: 300,
      public: true,
    },
    'sebarayat.sourceCredit': {
      section: 'sebarayat',
      type: 'text',
      label: 'Teks kredit sumber',
      description: 'Selalu tampil di bagian bawah setiap gambar dan video yang dibuat.',
      default: DEFAULT_SOURCE_CREDIT,
      required: true,
      maxLength: 140,
      public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

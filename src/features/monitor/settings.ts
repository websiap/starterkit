// Performance (SPEC section 11): the admin's own Google PageSpeed Insights API key. Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'pagespeed', title: 'PageSpeed', description: 'Pemeriksaan performa situs lewat Google PageSpeed Insights, sesuai permintaan atau tiap minggu per situs.', order: 160 },
  ],
  settings: {
    'monitor.pagespeedKey': {
      section: 'pagespeed', type: 'secret', label: 'API key PageSpeed', maxLength: 100,
      description: 'Buat di Google Cloud Console (APIs & Services > Credentials) dan aktifkan PageSpeed Insights API. Disimpan terenkripsi dan tidak ditampilkan kembali.',
      validate: (value) => (/^[A-Za-z0-9_-]{20,100}$/.test(value.trim()) ? null : 'API key berupa huruf, angka, garis bawah, dan tanda hubung, misalnya AIza...'),
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

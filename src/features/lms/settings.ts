// Settings of the course site (SPEC §5). The site name is the starter's `site.title`.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'lms-seo', title: 'SEO & Analytics', description: 'Deskripsi situs, URL kanonis, dan tag analytics.', order: 10 }],
  settings: {
    'lms.siteDescription': {
      section: 'lms-seo', type: 'textarea', label: 'Deskripsi situs', maxLength: 300, default: '', public: true,
      description: 'Dipakai sebagai meta description halaman katalog.',
    },
    'lms.siteUrl': {
      section: 'lms-seo', type: 'text', label: 'URL situs', default: '', public: true,
      description: 'Basis URL kanonis dan sitemap, misalnya https://member.zaduna.id. Kosongkan untuk memakai alamat permintaan.',
      validate: (value) => !value || /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(value) ? null : 'Gunakan URL https tanpa garis miring di akhir, misalnya https://member.zaduna.id.',
    },
    'lms.ogImage': {
      section: 'lms-seo', type: 'text', label: 'Gambar Open Graph', default: '', maxLength: 500, public: true,
      description: 'URL gambar saat tautan dibagikan.',
      validate: (value) => !value || /^https:\/\/\S+$/.test(value) ? null : 'Gunakan URL https.',
    },
    'lms.gaId': {
      section: 'lms-seo', type: 'text', label: 'Google Analytics ID', default: '', public: true,
      validate: (value) => !value || /^G-[A-Z0-9]{4,16}$/.test(value) ? null : 'Gunakan ID berformat G-XXXXXXXXXX.',
    },
    'lms.gtmId': {
      section: 'lms-seo', type: 'text', label: 'Google Tag Manager ID', default: '', public: true,
      validate: (value) => !value || /^GTM-[A-Z0-9]{4,12}$/.test(value) ? null : 'Gunakan ID berformat GTM-XXXXXXX.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

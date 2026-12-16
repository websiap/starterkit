// The brand: logo, icon, and installable app. Every value is edited on the page "Logo & aplikasi" (/admin/brand), not
// on the settings page, so all are hidden there. The versions are written by the plugin when a file changes.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { t } from '@/locale'

const version = (label: string) => ({ section: 'brand', type: 'number', label, default: 0, min: 0, integer: true, public: true, hidden: true }) as const

const declaration = defineSettings({
  sections: [{ id: 'brand', title: t('Logo & aplikasi'), order: 10 }],
  settings: {
    'brand.logoVersion': version(t('Versi logo')),
    'brand.logoDarkVersion': version(t('Versi logo mode gelap')),
    'brand.iconVersion': version(t('Versi ikon')),
    'brand.logoDisplay': {
      section: 'brand',
      type: 'select',
      label: t('Tampilan logo di menu samping'),
      default: 'logo-name',
      options: [{ value: 'logo-name', label: t('Logo dan nama') }, { value: 'logo', label: t('Logo saja') }],
      public: true,
      hidden: true,
    },
    'brand.shortName': {
      section: 'brand',
      type: 'text',
      label: t('Nama singkat aplikasi'),
      description: t('Tampil di bawah ikon di HP. Kosongkan untuk memakai nama situs.'),
      default: '',
      maxLength: 12,
      public: true,
      hidden: true,
    },
    'brand.maskableColor': {
      section: 'brand',
      type: 'text',
      label: t('Warna latar ikon'),
      description: t('Untuk HP yang memotong ikon menjadi bulat.'),
      default: '#ffffff',
      required: true,
      maxLength: 7,
      pattern: /^#[0-9a-fA-F]{6}$/,
      public: true,
      hidden: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

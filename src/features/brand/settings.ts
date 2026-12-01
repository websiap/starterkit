// The brand: logo, icon, and installable app. Every value is edited on the page "Logo & aplikasi" (/admin/brand), not
// on the settings page, so all are hidden there. The versions are written by the plugin when a file changes.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const version = (label: string) => ({ section: 'brand', type: 'number', label, default: 0, min: 0, integer: true, public: true, hidden: true }) as const

const declaration = defineSettings({
  sections: [{ id: 'brand', title: 'Logo & aplikasi', order: 10 }],
  settings: {
    'brand.logoVersion': version('Versi logo'),
    'brand.logoDarkVersion': version('Versi logo mode gelap'),
    'brand.iconVersion': version('Versi ikon'),
    'brand.logoDisplay': {
      section: 'brand',
      type: 'select',
      label: 'Tampilan logo di menu samping',
      default: 'logo-name',
      options: [{ value: 'logo-name', label: 'Logo dan nama' }, { value: 'logo', label: 'Logo saja' }],
      public: true,
      hidden: true,
    },
    'brand.shortName': {
      section: 'brand',
      type: 'text',
      label: 'Nama singkat aplikasi',
      description: 'Tampil di bawah ikon di HP. Kosongkan untuk memakai nama situs.',
      default: '',
      maxLength: 12,
      public: true,
      hidden: true,
    },
    'brand.maskableColor': {
      section: 'brand',
      type: 'text',
      label: 'Warna latar ikon',
      description: 'Untuk HP yang memotong ikon menjadi bulat.',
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

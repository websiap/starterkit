// The business profile shown on printed documents. The business name is the starter's `site.title`.
// Facts that rules depend on (base currency, books start date, fiscal year, time zone, lock date) live in
// `ledger_books` instead, changed through the ledger's own methods.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'business', title: 'Profil usaha', description: 'Tampil di faktur, kuitansi, dan dokumen cetak lainnya.', order: 10 }],
  settings: {
    'business.address': {
      section: 'business',
      type: 'textarea',
      label: 'Alamat',
      default: '',
      maxLength: 500,
    },
    'business.phone': {
      section: 'business',
      type: 'text',
      label: 'Telepon',
      default: '',
      maxLength: 30,
      pattern: /^[0-9+()\-\s]*$/,
    },
    'business.email': {
      section: 'business',
      type: 'text',
      label: 'Email',
      default: '',
      maxLength: 120,
      pattern: /^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    'business.npwp': {
      section: 'business',
      type: 'text',
      label: 'NPWP',
      description: '15 atau 16 digit, boleh dengan titik dan tanda hubung.',
      default: '',
      maxLength: 25,
      validate: (value) => !value || [15, 16].includes(value.replace(/\D/g, '').length) ? null : 'NPWP harus 15 atau 16 digit.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

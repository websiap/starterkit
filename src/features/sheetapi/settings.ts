import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'sheetapi', title: 'SheetAPI', order: 120 }],
  settings: {
    'sheetapi.tzOffset': {
      section: 'sheetapi', type: 'number', label: 'Offset zona waktu', default: 7, min: -12, max: 14, step: 0.5,
      description: 'Selisih jam dari UTC untuk nilai DATETIME.',
    },
    'sheetapi.publicDocs': {
      section: 'sheetapi', type: 'boolean', label: 'Dokumentasi publik', default: false,
      description: 'Izinkan siapa pun membaca dokumentasi spreadsheet yang dapat diakses akun Google default, tanpa token API.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'expenses', title: 'Rumah tangga', description: 'Pengaturan buku pengeluaran bersama.', order: 10 }],
  settings: {
    'expenses.timezone': {
      section: 'expenses',
      type: 'text',
      label: 'Zona waktu rumah tangga',
      description: 'Nama zona waktu IANA, misalnya Asia/Jakarta. Pekan dimulai hari Senin.',
      default: 'Asia/Jakarta',
      required: true,
      maxLength: 100,
      validate(value: string) {
        try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return null }
        catch { return 'Masukkan zona waktu IANA yang valid, misalnya Asia/Jakarta.' }
      },
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

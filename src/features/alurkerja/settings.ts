import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    {
      id: 'alurkerja',
      title: 'Organisasi & Alur Kerja',
      description: 'Zona waktu dan format tanggal default untuk tenggat tugas dan laporan.',
      order: 200,
    },
  ],
  settings: {
    'alurkerja.timezone': {
      section: 'alurkerja',
      type: 'select',
      label: 'Zona waktu',
      default: 'Asia/Jakarta',
      options: [
        { value: 'Asia/Jakarta', label: 'WIB — Asia/Jakarta' },
        { value: 'Asia/Makassar', label: 'WITA — Asia/Makassar' },
        { value: 'Asia/Jayapura', label: 'WIT — Asia/Jayapura' },
        { value: 'UTC', label: 'UTC' },
      ],
    },
    'alurkerja.dateFormat': {
      section: 'alurkerja',
      type: 'select',
      label: 'Format tanggal',
      default: 'DD/MM/YYYY',
      options: [
        { value: 'DD/MM/YYYY', label: 'DD/MM/YYYY (20/12/2026)' },
        { value: 'YYYY-MM-DD', label: 'YYYY-MM-DD (2026-12-20)' },
        { value: 'MM/DD/YYYY', label: 'MM/DD/YYYY (12/20/2026)' },
      ],
    },
    'alurkerja.maxUploadMb': {
      section: 'alurkerja',
      type: 'number',
      label: 'Maksimum ukuran unggahan file (MB)',
      description: 'Batas ukuran unggahan file ke R2 untuk widget file dan form file_upload (1–95 MB).',
      default: 25,
      min: 1,
      max: 95,
      step: 1,
      integer: true,
    },
  },
})

export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

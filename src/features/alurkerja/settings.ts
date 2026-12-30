import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    {
      id: 'alurkerja',
      title: 'Organisasi & Alur Kerja',
      description: 'Zona waktu, format tanggal, unggahan, dan pengingat tenggat.',
      order: 200,
    },
  ],
  settings: {
    'alurkerja.timezone': {
      section: 'alurkerja',
      type: 'select',
      // Read in the browser: the times of schedules and deliveries are shown in it.
      public: true,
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
      description: 'Batas ukuran setiap file yang diunggah ke alur kerja atau diisikan pada tugas (1–95 MB).',
      default: 25,
      min: 1,
      max: 95,
      step: 1,
      integer: true,
    },
    'alurkerja.reminderHours': {
      section: 'alurkerja',
      type: 'number',
      label: 'Pengingat sebelum tenggat (jam)',
      description: 'Penerima tugas diberi tahu sekian jam sebelum tenggat. Isi 0 untuk mematikannya; pemberitahuan saat tenggat terlewat tetap dikirim.',
      default: 24,
      min: 0,
      max: 336,
      step: 1,
      integer: true,
    },
  },
})

export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    {
      id: 'flowkit',
      title: 'Flowkit',
      description: 'Pengaturan mesin otomasi, retensi riwayat eksekusi, dan batas eksekusi alur.',
      order: 350,
    },
  ],
  settings: {
    'flowkit.retentionDays': {
      section: 'flowkit',
      type: 'number',
      label: 'Retensi riwayat eksekusi (hari)',
      description: 'Riwayat eksekusi yang lebih lama dari jumlah hari ini dihapus otomatis setiap hari.',
      default: 30,
      min: 1,
      max: 365,
      integer: true,
    },
    'flowkit.httpTimeoutMs': {
      section: 'flowkit',
      type: 'number',
      label: 'Timeout HTTP Request (ms)',
      description: 'Batas waktu tunggu maksimal untuk setiap panggilan HTTP keluar dari langkah alur.',
      default: 15_000,
      min: 1_000,
      max: 25_000,
      integer: true,
    },
    'flowkit.maxSteps': {
      section: 'flowkit',
      type: 'number',
      label: 'Maksimal langkah per alur',
      description: 'Jumlah maksimal langkah (termasuk trigger) dalam satu alur.',
      default: 25,
      min: 2,
      max: 50,
      integer: true,
    },
    'flowkit.minScheduleMinutes': {
      section: 'flowkit',
      type: 'number',
      label: 'Interval minimum scheduler (menit)',
      description: 'Batas tercepat untuk trigger berulang agar aman di Cloudflare Workers Free plan.',
      default: 5,
      min: 1,
      max: 60,
      integer: true,
    },
  },
})

export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

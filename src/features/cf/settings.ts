// Admin options of the Cloudflare core (docs/cf-manager/SPEC.md "Navigation"). Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [{ id: 'cf', title: 'Cloudflare', description: 'Sinkronisasi snapshot dan perilaku bawaan.', order: 40 }],
  settings: {
    'cf.syncHours': {
      section: 'cf',
      type: 'select',
      label: 'Sinkron otomatis',
      description: 'Dijalankan oleh alarm Durable Object, beberapa akun per langkah. Tombol "Sinkronkan" tetap bisa dipakai kapan saja.',
      default: '6',
      options: [
        { value: '0', label: 'Mati' },
        { value: '1', label: 'Tiap 1 jam' },
        { value: '3', label: 'Tiap 3 jam' },
        { value: '6', label: 'Tiap 6 jam' },
        { value: '12', label: 'Tiap 12 jam' },
        { value: '24', label: 'Tiap 24 jam' },
      ],
    },
    'cf.syncParallel': {
      section: 'cf',
      type: 'number',
      label: 'Akun disinkronkan bersamaan',
      description: 'Lebih kecil: lebih lambat, tetapi lebih jauh dari batas API Cloudflare dan batas subrequest.',
      default: 3,
      min: 1,
      max: 6,
      integer: true,
    },
    'cf.tunnelAutoDns': {
      section: 'cf',
      type: 'boolean',
      label: 'DNS otomatis di editor tunnel',
      description: 'Kotak "Kelola DNS otomatis" tercentang saat editor tunnel dibuka.',
      default: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

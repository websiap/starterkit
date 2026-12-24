import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { DEFAULT_TIMEZONE, TIMEZONES } from './time'

const declaration = defineSettings({
  sections: [{ id: 'armada', title: 'Pemesanan', description: 'Berlaku untuk semua pesanan mobil.', order: 50 }],
  settings: {
    'armada.timezone': {
      section: 'armada',
      type: 'select',
      label: 'Zona waktu',
      description: 'Menentukan jam pesanan dan pergantian hari di seluruh aplikasi. Atur sebelum pesanan pertama: jam pesanan yang sudah ada ikut bergeser.',
      default: DEFAULT_TIMEZONE,
      options: TIMEZONES.map(({ value, label }) => ({ value, label })),
      // The pages show every time in this zone, whatever the device says.
      public: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

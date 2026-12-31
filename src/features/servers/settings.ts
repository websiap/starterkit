import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    { id: 'servers', title: 'Terminal', description: 'Batas sesi terminal ke server. Admin memakai root; member memakai akun Linux yang dipilih admin.', order: 200 },
  ],
  settings: {
    'servers.idleMinutes': {
      section: 'servers', type: 'number', label: 'Tutup setelah tidak aktif (menit)', default: 30, min: 5, max: 240, integer: true,
      description: 'Sesi ditutup bila tidak ada ketikan selama ini. Output dari server tidak dihitung.',
    },
    'servers.maxHours': {
      section: 'servers', type: 'number', label: 'Lama maksimal sesi (jam)', default: 8, min: 1, max: 24, integer: true,
      description: 'Sesi ditutup setelah berjalan selama ini, aktif atau tidak.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

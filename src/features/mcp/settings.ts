import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { CLIENT_PRESETS } from './clients'
import { canonicalBaseUrl } from './config'

const declaration = defineSettings({
  sections: [{ id: 'mcp', title: 'Akses MCP', description: 'Izinkan aplikasi AI (Claude, ChatGPT) memakai akun pengguna lewat MCP, atas persetujuan pengguna.', order: 300, toggle: 'mcp.enabled' }],
  settings: {
    'mcp.enabled': {
      section: 'mcp', type: 'boolean', label: 'Aktifkan MCP', default: false,
      description: 'Menonaktifkan hanya menjeda: koneksi yang ada berlanjut saat diaktifkan lagi. Untuk memutus semuanya, pakai "Cabut semua koneksi".',
    },
    'mcp.access': {
      section: 'mcp', type: 'select', label: 'Yang boleh memakai MCP', default: 'user', public: true,
      options: [{ value: 'user', label: 'Semua pengguna' }, { value: 'admin', label: 'Hanya admin' }],
      description: '"Hanya admin" menjeda koneksi member tanpa mencabutnya, dan menyembunyikan menu Koneksi MCP dari member.',
    },
    'mcp.baseUrl': {
      section: 'mcp', type: 'text', label: 'URL dasar aplikasi', default: '', maxLength: 200,
      description: 'Alamat publik aplikasi ini, mis. https://aplikasi.example.com. Mengubahnya memutus semua koneksi yang ada.',
      validate: value => !value || canonicalBaseUrl(value) ? null : 'Gunakan origin HTTPS tanpa path, query, atau fragmen (HTTP hanya untuk localhost).',
    },
    'mcp.allowedClients': {
      section: 'mcp', type: 'multiselect', label: 'Klien yang diizinkan', default: [],
      options: CLIENT_PRESETS.map(preset => ({ value: preset.id, label: preset.label })),
      description: 'Tidak ada klien yang dipercaya secara bawaan. Mengubah daftar ini memutus semua koneksi yang ada.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

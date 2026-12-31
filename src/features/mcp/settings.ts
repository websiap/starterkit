import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { CLIENT_PRESETS } from './clients'
import { canonicalBaseUrl } from './config'
import { navLabel, roleLabel } from '@/app.config'
import { t } from '@/locale'

const declaration = defineSettings({
  sections: [{ id: 'mcp', title: t('Akses MCP'), description: t('Izinkan aplikasi AI (Claude, ChatGPT) memakai akun pengguna lewat MCP, atas persetujuan pengguna.'), order: 300, toggle: 'mcp.enabled' }],
  settings: {
    'mcp.enabled': {
      section: 'mcp', type: 'boolean', label: t('Aktifkan MCP'), default: false,
      description: t('Menonaktifkan hanya menjeda: koneksi yang ada berlanjut saat diaktifkan lagi. Untuk memutus semuanya, pakai "Cabut semua koneksi".'),
    },
    'mcp.access': {
      section: 'mcp', type: 'select', label: t('Yang boleh memakai MCP'), default: 'user', public: true,
      options: [{ value: 'user', label: t('Semua pengguna') }, { value: 'admin', label: t('Hanya {admin}', { admin: roleLabel('admin') }) }],
      description: t('"Hanya {admin}" menjeda koneksi {member} tanpa mencabutnya, dan menyembunyikan menu {mcp} dari {member}.', { admin: roleLabel('admin'), member: roleLabel('member'), mcp: navLabel('/app/mcp', t('Koneksi MCP')) }),
    },
    'mcp.baseUrl': {
      section: 'mcp', type: 'text', label: t('URL dasar aplikasi'), default: '', maxLength: 200,
      description: t('Alamat publik aplikasi ini, mis. https://aplikasi.example.com. Mengubahnya memutus semua koneksi yang ada.'),
      validate: value => !value || canonicalBaseUrl(value) ? null : t('Gunakan origin HTTPS tanpa path, query, atau fragmen (HTTP hanya untuk localhost).'),
    },
    'mcp.allowedClients': {
      section: 'mcp', type: 'multiselect', label: t('Klien yang diizinkan'), default: [],
      options: CLIENT_PRESETS.map(preset => ({ value: preset.id, label: preset.label })),
      description: t('Tidak ada klien yang dipercaya secara bawaan. Mengubah daftar ini memutus semua koneksi yang ada.'),
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

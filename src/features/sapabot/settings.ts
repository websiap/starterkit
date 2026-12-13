// Admin-editable settings for SapaBot. Pure module: no React, Hono, DB, or cloudflare:* imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    {
      id: 'sapabot',
      title: 'SapaBot',
      description: 'Identitas asisten AI dan pengaturan umum layanan pelanggan.',
      order: 200,
    },
  ],
  settings: {
    'sapabot.botName': {
      section: 'sapabot',
      type: 'text',
      label: 'Nama asisten',
      description: 'Nama yang dipakai bot saat menyapa pelanggan.',
      default: 'SapaBot',
      maxLength: 80,
    },
    'sapabot.businessName': {
      section: 'sapabot',
      type: 'text',
      label: 'Nama bisnis',
      description: 'Nama toko atau perusahaan Anda yang dikenal oleh asisten AI.',
      default: '',
      maxLength: 120,
    },
  },
})

export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

// SebarAyat overrides for starter settings. Public sign-up stays off because visitors use `/` without an account.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'site.title': {
    label: 'Nama situs',
    description: 'Tampil di header, judul halaman, dan kredit default gambar/video.',
  },
} satisfies SettingOverrides

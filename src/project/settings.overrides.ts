// Mizwala's changes to starter settings. One instance is one mosque, so the site's name is the mosque's name.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'site.title': { label: 'Nama masjid', description: 'Tampil di layar TV, header, dan judul halaman.' },
} satisfies SettingOverrides

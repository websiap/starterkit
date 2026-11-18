// Starter settings this project changes. People join through invitation links: public signup can never be turned on.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
  'site.title': { label: 'Nama perusahaan', description: 'Tampil di sidebar, judul halaman, dan undangan.' },
} satisfies SettingOverrides

// Starter settings this project changes. People join through invitation links: public signup can never be turned on.
import type { SettingOverrides } from '@/features/settings/registry'

export default {
  'auth.publicSignup': { hidden: true },
  'site.title': { label: 'Nama perusahaan', description: 'Tampil di sidebar, judul halaman, undangan, dan sebagai nama aplikasi di HP. Baca catatan di Logo & aplikasi sebelum mengubahnya setelah tim memasang aplikasi.' },
} satisfies SettingOverrides

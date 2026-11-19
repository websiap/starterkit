// Ruang Tim's settings (Pengelolaan > Pengaturan). The company name is the starter's `site.title` (relabelled in
// src/project/settings.overrides.ts). Pure: the admin bundle and the Durable Object both import it.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { APP_IDENTITY_NOTE, TIME_ZONES } from './contract'

const declaration = defineSettings({
  sections: [
    { id: 'ruangtim-company', title: 'Perusahaan', description: 'Zona waktu dipakai untuk tenggat, jadwal, dan pengingat.', order: 10 },
    { id: 'ruangtim-invitations', title: 'Undangan', description: 'Tautan undangan yang dibagikan lewat WhatsApp atau disalin.', order: 20 },
    { id: 'ruangtim-files', title: 'Berkas', order: 30 },
    { id: 'ruangtim-activity', title: 'Aktivitas', order: 40 },
    { id: 'ruangtim-app', title: 'Aplikasi', description: 'Ruang Tim bisa dipasang di HP dan komputer seperti aplikasi. Logonya diunggah di Pengelolaan > Logo & aplikasi, bersama nama singkatnya.', order: 50 },
  ],
  settings: {
    'ruangtim.timeZone': {
      section: 'ruangtim-company', type: 'select', label: 'Zona waktu', default: 'Asia/Jakarta', public: true,
      options: TIME_ZONES.map(zone => ({ value: zone.value, label: zone.label })),
    },
    'ruangtim.inviteDays': {
      section: 'ruangtim-invitations', type: 'number', label: 'Masa berlaku tautan (hari)', default: 7, min: 1, max: 30, integer: true,
      description: 'Tautan yang lewat masa berlakunya bisa dikirim ulang dari halaman Anggota.',
    },
    'ruangtim.maxUploadMb': {
      section: 'ruangtim-files', type: 'number', label: 'Ukuran berkas maksimum (MB)', default: 25, min: 1, max: 95, integer: true,
      description: 'Per berkas. Paling besar 95 MB (batas ukuran permintaan Cloudflare Workers).',
    },
    'ruangtim.activityDays': {
      section: 'ruangtim-activity', type: 'number', label: 'Simpan aktivitas (hari)', default: 365, min: 30, max: 3650, integer: true,
      description: 'Catatan di halaman Aktivitas yang lebih lama dari ini dihapus setiap hari.',
    },
    'ruangtim.appShortName': {
      section: 'ruangtim-app', type: 'text', label: 'Nama singkat aplikasi', default: '', maxLength: 12, public: true,
      description: `Tampil di bawah ikon di layar HP. Kosongkan untuk memakai nama perusahaan. ${APP_IDENTITY_NOTE}`,
    },
    // The version of the uploaded logo (its upload time; 0 = none), written by the plugin (members.setLogo).
    'ruangtim.logo': { section: 'ruangtim-app', type: 'number', label: 'Logo', default: 0, min: 0, integer: true, hidden: true, public: true },
    'ruangtim.offline': {
      section: 'ruangtim-app', type: 'boolean', label: 'Baca saat offline', default: true, public: true,
      description: 'Papan dan chat yang terakhir dibuka disimpan di perangkat masing-masing, jadi tetap bisa dibaca tanpa internet. Matikan bila data tidak boleh tersimpan di perangkat; salinan yang ada dihapus saat aplikasi dibuka lagi.',
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

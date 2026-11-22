// Admin options of the mailbox (docs/mailbox/SPEC.md "Settings"). Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const DOMAIN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/

const declaration = defineSettings({
  sections: [{ id: 'mailbox', title: 'Email', description: 'Penerimaan email untuk domain ini.', order: 50 }],
  settings: {
    'mailbox.domain': {
      section: 'mailbox',
      type: 'text',
      label: 'Domain email',
      description: 'Domain tempat alias berada, misalnya contoh.id. Kosong: semua email ditolak.',
      default: '',
      maxLength: 253,
      validate: (value) => (value === '' || DOMAIN.test(value) ? null : 'Tulis domain dengan huruf kecil, misalnya contoh.id.'),
    },
    'mailbox.catchAll': {
      section: 'mailbox',
      type: 'boolean',
      label: 'Catch-all',
      description: 'Alamat yang belum ada dibuat otomatis saat email pertama datang. Mati: hanya alias yang dibuat manual menerima email.',
      default: true,
    },
    'mailbox.catchAllOwner': {
      section: 'mailbox',
      type: 'text',
      label: 'Pemilik alias otomatis',
      description: 'Nama pengguna yang memiliki alias baru dari catch-all. Kosong, atau akun yang tidak aktif: admin pertama.',
      default: '',
      maxLength: 40,
    },
    'mailbox.autoAliasDailyLimit': {
      section: 'mailbox',
      type: 'number',
      label: 'Batas alias otomatis per 24 jam',
      description: 'Semua akun bersama. Melindungi dari spammer yang menebak alamat.',
      default: 50,
      min: 0,
      max: 10000,
      integer: true,
    },
    'mailbox.trashRetentionDays': {
      section: 'mailbox',
      type: 'number',
      label: 'Simpan email di Sampah (hari)',
      description: 'Setelah itu email dan file aslinya dihapus permanen.',
      default: 30,
      min: 1,
      max: 3650,
      integer: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

// Alerts (SPEC section 9): where they go and which kinds are sent. Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { isAddress } from '@/features/mail/contract'

/** A numeric chat id (groups and channels are negative) or a public channel's `@username`. From server-manager. */
export const CHAT_ID = /^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/
/** What @BotFather gives: the bot's number, a colon, and a secret part. */
export const BOT_TOKEN = /^\d+:[A-Za-z0-9_-]{30,}$/

const declaration = defineSettings({
  sections: [
    { id: 'alerts', title: 'Peringatan', description: 'Kabar lewat Telegram dan email saat situs turun, naik lagi, koneksinya terputus, ada kerentanan baru, atau jadwal pembaruan selesai. Satu kabar per kejadian.', order: 150 },
  ],
  settings: {
    'alerts.down': { section: 'alerts', type: 'boolean', label: 'Situs turun', description: 'Beranda gagal dibuka dua kali berturut-turut.', default: true },
    'alerts.up': { section: 'alerts', type: 'boolean', label: 'Situs naik lagi', description: 'Beranda bisa dibuka lagi setelah turun.', default: true },
    'alerts.lost': { section: 'alerts', type: 'boolean', label: 'Koneksi terputus', description: 'Situs yang terhubung tidak menjawab perintah dashboard.', default: true },
    'alerts.vuln': { section: 'alerts', type: 'boolean', label: 'Kerentanan baru', description: 'WPVulnerability mencatat kerentanan baru pada versi yang terpasang.', default: true },
    'alerts.schedule': { section: 'alerts', type: 'boolean', label: 'Pembaruan terjadwal', description: 'Hasil sebuah jadwal setelah semua pembaruannya selesai, atau jadwal yang terlewat.', default: true },
    'alerts.botToken': {
      section: 'alerts', type: 'secret', label: 'Token bot Telegram', maxLength: 100,
      description: 'Dari @BotFather, misalnya 123456:ABC-DEF... Disimpan terenkripsi dan tidak ditampilkan kembali.',
      validate: (value) => (BOT_TOKEN.test(value.trim()) ? null : 'Token bot berbentuk 123456:ABC-DEF... dari @BotFather.'),
    },
    'alerts.chatId': {
      section: 'alerts', type: 'text', label: 'Chat id Telegram', default: '', maxLength: 40,
      description: 'Angka seperti 123456789 atau -1001234567890 (grup), atau @namakanal. Bot harus sudah ada di chat itu.',
      validate: (value) => (value === '' || CHAT_ID.test(value.trim()) ? null : 'Tulis angka seperti -1001234567890 atau @namakanal.'),
    },
    'alerts.email': {
      section: 'alerts', type: 'text', label: 'Kirim juga ke email', default: '', maxLength: 254,
      description: 'Kosongkan bila tidak perlu. Dikirim lewat server SMTP di bagian Email (SMTP).',
      validate: (value) => (value === '' || isAddress(value.trim()) ? null : 'Isi alamat email yang valid.'),
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

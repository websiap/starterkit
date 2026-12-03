// Telegram alerts (docs/server-manager/SPEC.md "Status and alerts"). Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

/** A numeric chat id (groups and channels are negative) or a public channel's `@username`. */
export const CHAT_ID = /^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/
/** What @BotFather gives: the bot's number, a colon, and a secret part. */
export const BOT_TOKEN = /^\d+:[A-Za-z0-9_-]{30,}$/

const declaration = defineSettings({
  sections: [
    { id: 'alerts', title: 'Peringatan Telegram', description: 'Kabar ke Telegram saat server mati lebih dari 2 menit dan saat pulih.', order: 210 },
  ],
  settings: {
    'alerts.enabled': {
      section: 'alerts', type: 'boolean', label: 'Kirim peringatan', default: false,
      description: 'Butuh token bot dan chat id. Coba dengan tombol "Kirim pesan tes" di menu Peringatan.',
    },
    'alerts.botToken': {
      section: 'alerts', type: 'secret', label: 'Token bot', maxLength: 100,
      description: 'Dari @BotFather, misalnya 123456:ABC-DEF... Disimpan terenkripsi dan tidak ditampilkan kembali.',
      validate: (value) => (BOT_TOKEN.test(value.trim()) ? null : 'Token bot berbentuk 123456:ABC-DEF... dari @BotFather.'),
    },
    'alerts.chatId': {
      section: 'alerts', type: 'text', label: 'Chat id', default: '', maxLength: 40,
      description: 'Angka seperti 123456789 atau -1001234567890 (grup), atau @namakanal. Bot harus sudah ada di chat itu.',
      validate: (value) => (value === '' || CHAT_ID.test(value.trim()) ? null : 'Tulis angka seperti -1001234567890 atau @namakanal.'),
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

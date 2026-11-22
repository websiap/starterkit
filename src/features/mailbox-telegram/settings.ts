// The Telegram forwarding's options (docs/mailbox/SPEC.md "Telegram"). Pure: the admin bundle imports it too. All hidden from
// the starter's settings form: /admin/telegram is the one place to change them (server.ts `save`), so they live in one place.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

/** A numeric chat id (groups and channels are negative) or a public channel's `@username`. */
export const CHAT_ID = /^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/

/** What @BotFather gives: the bot's number, a colon, and a secret part. */
export const BOT_TOKEN = /^\d+:[A-Za-z0-9_-]{30,}$/

const declaration = defineSettings({
  sections: [{ id: 'mailbox-telegram', title: 'Telegram', description: 'Diatur di menu Telegram.', order: 55 }],
  settings: {
    'telegram.enabled': {
      section: 'mailbox-telegram',
      hidden: true,
      type: 'boolean',
      label: 'Teruskan ke Telegram',
      description: 'Butuh token bot dan chat id.',
      default: false,
    },
    'telegram.botToken': {
      section: 'mailbox-telegram',
      hidden: true,
      type: 'secret',
      label: 'Token bot',
      description: 'Dari @BotFather, misalnya 123456:ABC-DEF... Disimpan terenkripsi. Nilai yang tersimpan tidak ditampilkan kembali.',
      maxLength: 100,
      validate: (value) => (BOT_TOKEN.test(value.trim()) ? null : 'Token bot berbentuk 123456:ABC-DEF... dari @BotFather.'),
    },
    'telegram.chatId': {
      section: 'mailbox-telegram',
      hidden: true,
      type: 'text',
      label: 'Chat id',
      description: 'Angka seperti 123456789 atau -1001234567890 (grup), atau @namakanal.',
      default: '',
      maxLength: 40,
      validate: (value) => (value === '' || CHAT_ID.test(value.trim()) ? null : 'Tulis angka seperti -1001234567890 atau @namakanal.'),
    },
    'telegram.appUrl': {
      section: 'mailbox-telegram',
      hidden: true,
      type: 'text',
      label: 'Alamat aplikasi',
      description: 'Untuk link "Buka di aplikasi". Diisi sendiri dari alamat yang dipakai admin.',
      default: '',
      maxLength: 200,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

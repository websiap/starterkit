// Admin options of the Telegram forwarding (docs/mailbox/SPEC.md "Telegram"). Pure: the admin bundle imports it too.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

/** A numeric chat id (groups and channels are negative) or a public channel's `@username`. */
export const CHAT_ID = /^(?:-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/

const declaration = defineSettings({
  sections: [{ id: 'mailbox-telegram', title: 'Telegram', description: 'Setiap surat yang masuk dikirim juga ke satu chat Telegram. Cara termudah: menu Telegram, tombol Hubungkan.', order: 55 }],
  settings: {
    'telegram.enabled': {
      section: 'mailbox-telegram',
      type: 'boolean',
      label: 'Teruskan ke Telegram',
      description: 'Butuh token bot dan chat id di bawah.',
      default: false,
    },
    'telegram.botToken': {
      section: 'mailbox-telegram',
      type: 'secret',
      label: 'Token bot',
      description: 'Dari @BotFather, misalnya 123456:ABC-DEF... Disimpan terenkripsi. Nilai yang tersimpan tidak ditampilkan kembali.',
      maxLength: 100,
      validate: (value) => (/^\d+:[A-Za-z0-9_-]{30,}$/.test(value.trim()) ? null : 'Token bot berbentuk 123456:ABC-DEF... dari @BotFather.'),
    },
    'telegram.chatId': {
      section: 'mailbox-telegram',
      type: 'text',
      label: 'Chat id',
      description: 'Terisi sendiri lewat tombol Hubungkan di menu Telegram. Manual: angka seperti 123456789 atau -1001234567890 (grup), atau @namakanal.',
      default: '',
      maxLength: 40,
      validate: (value) => (value === '' || CHAT_ID.test(value.trim()) ? null : 'Tulis angka seperti -1001234567890 atau @namakanal.'),
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

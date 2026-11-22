// Shapes shared by the Telegram plugin's server, routes, and admin page. Pure.

export type TelegramStatus = {
  enabled: boolean
  /** A token row exists. */
  tokenSaved: boolean
  /** It also decrypts. */
  tokenUsable: boolean
  settingsKeyMissing: boolean
  chatId: string
  /** Enabled rules that send to Telegram. Without one, nothing is sent. */
  rules: number
  /** The app's origin used in links; empty until an admin opened /admin/telegram. */
  appUrl: string
}

/** Server-only: holds the bot token. Never returned by a route. */
export type TelegramTarget = { token: string; chatId: string; appUrl: string }

export type TelegramChat = { id: string; type: string; title: string }
export type TelegramChats = { bot: string | null; chats: TelegramChat[] }

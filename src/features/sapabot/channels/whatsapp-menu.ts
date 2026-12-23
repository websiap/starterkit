// How a menu looks on WhatsApp Cloud API (SPEC 7.5): reply buttons, or a list. Pure: the preview page draws the same.
import type { AutoRow } from '../auto/decide'

/** Meta's limits for reply buttons, read on 2026-12-23. */
const MAX_BUTTONS = 3
const MAX_BUTTON_TITLE = 20
const MAX_BUTTONS_BODY = 1024

export const LIST_BUTTON = 'Lihat pilihan'
const LIST_SECTION = 'Pilihan'

export type WhatsAppMenu =
  | { type: 'button'; body: { text: string }; action: { buttons: { type: 'reply'; reply: { id: string; title: string } }[] } }
  | { type: 'list'; body: { text: string }; action: { button: string; sections: { title: string; rows: { id: string; title: string }[] }[] } }

/** Reply buttons when all fits; otherwise a list, which takes every menu within the limits of 7.2 (10 rows, title 24, body 4096). */
export function whatsAppMenu({ body, rows }: { body: string; rows: AutoRow[] }): WhatsAppMenu {
  const options = rows.map(row => ({ id: row.ref, title: `${row.key}. ${row.label}` }))
  const text = { text: body }
  return options.length <= MAX_BUTTONS && options.every(o => o.title.length <= MAX_BUTTON_TITLE) && body.length <= MAX_BUTTONS_BODY
    ? { type: 'button', body: text, action: { buttons: options.map(reply => ({ type: 'reply', reply })) } }
    : { type: 'list', body: text, action: { button: LIST_BUTTON, sections: [{ title: LIST_SECTION, rows: options }] } }
}

// Putting values into the pages this plugin writes by hand as HTML text (print, /r, /q). JSX escapes by itself.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** A value as text or inside a quoted attribute. */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ENTITIES[char]!)

/** A value inside a <script>, as JavaScript or JSON: `<` can end the script, and U+2028/U+2029 end a line in old browsers. */
export const scriptJson = (value: unknown) =>
  JSON.stringify(value).replace(/[<\u2028\u2029]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)

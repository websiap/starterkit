// Printing a document from the SPA: a new window with the document alone, then the browser's print dialog.

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
/** Text made safe for HTML. */
export const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!)

const STYLE = `
  *{box-sizing:border-box} body{font:12px/1.5 system-ui,sans-serif;color:#111;margin:24px}
  h1{font-size:18px;margin:0} .muted{color:#555} header{display:flex;justify-content:space-between;gap:24px;margin-bottom:16px}
  table{width:100%;border-collapse:collapse;margin-top:12px} th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
  th{font-weight:600;border-bottom:1.5px solid #111} .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  tfoot td{font-weight:600;border-top:1.5px solid #111;border-bottom:none} .signs{display:flex;gap:48px;margin-top:48px}
  .signs div{flex:1;border-top:1px solid #111;padding-top:4px;text-align:center}
  @page{size:A4;margin:16mm} @media print{body{margin:0}}`

/** Opens `body` (trusted HTML: escape every value with escapeHtml) in a print window. Throws when popups are blocked. `landscape` prints the page sideways (a report with many columns). */
export function printHtml(title: string, body: string, { landscape = false }: { landscape?: boolean } = {}) {
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) throw new Error('Jendela cetak diblokir browser. Izinkan pop-up untuk situs ini.')
  win.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${STYLE}${landscape ? '@page{size:A4 landscape;margin:12mm}' : ''}</style></head><body>${body}</body></html>`)
  win.document.close()
  win.focus()
  win.print()
}

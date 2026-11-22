/** @jsxImportSource hono/jsx */
// The floating WhatsApp button (INVENTORY 13.7): the organisation's help line, one tap away on every public page. The
// number is a setting, so a site without a help line shows no button at all; the text bubble is optional. The link is a
// `wa.me` compose link — opening it is not a message and is never recorded, and nothing about the visitor is attached.

/** The digits of a phone number typed with spaces, dashes or a leading zero, as `wa.me` wants them (62…), or null. */
export function whatsappDigits(typed: string): string | null {
  const digits = typed.replace(/[^\d]/g, '')
  if (digits === '') return null
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits
  // A `wa.me` link needs a country code and a plausible length; anything else is a typing mistake, not a number.
  return /^[1-9]\d{7,14}$/.test(normalized) ? normalized : null
}

export function WhatsAppButton({ number, text }: { number: string; text: string }) {
  const digits = whatsappDigits(number)
  if (!digits) return null
  return <div class="wa-float">
    <a class="wa-float-btn" href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer"
      aria-label="Hubungi kami lewat WhatsApp">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.6-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-2-1.2 7.4 7.4 0 0 1-1.4-1.7c-.1-.2 0-.4.1-.5l.5-.6c.1-.2.1-.3 0-.5l-.7-1.7c-.2-.4-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-1 2.2 5.2 5.2 0 0 0 1.1 2.8 11.3 11.3 0 0 0 4.4 3.9c1.6.7 2.3.7 3 .6a2.6 2.6 0 0 0 1.7-1.2 2.1 2.1 0 0 0 .2-1.2c-.1-.2-.2-.2-.5-.3z" /></svg>
    </a>
    {text && <span class="wa-float-text">{text}</span>}
  </div>
}

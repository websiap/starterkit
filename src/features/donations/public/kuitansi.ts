// The printable receipt page's client entry: it draws the receipt's QR and prints the page. The QR writer is a chunk of
// its own, loaded only when the receipt shows a QR; nothing comes from another site. The QR encodes this page's own public
// URL, so a scan opens the same assertion.
const config = JSON.parse(document.getElementById('receipt-config')!.textContent!) as { invoice: string }

const img = document.querySelector<HTMLImageElement>('[data-qr]')
if (img) {
  try {
    const { renderSVG } = await import('uqr')
    img.src = `data:image/svg+xml,${encodeURIComponent(renderSVG(`${location.origin}/kuitansi/${config.invoice}`, { ecc: 'M' }))}`
  } catch {
    img.alt = 'Kode QR tidak bisa dibuat'
    img.closest('.invoice-qr-card')?.classList.add('hidden')
  }
}

document.querySelector('[data-print]')?.addEventListener('click', () => window.print())
export {}

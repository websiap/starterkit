// The printable receipt page's client entry: it draws the receipt's QR (user decision 2026-11-22: the QR writer
// is client-side code, loaded by dynamic import from esm.sh with the version pinned in the URL — never a Worker
// dependency) and prints the page. The QR encodes this page's own public URL, so a scan opens the same assertion.
const config = JSON.parse(document.getElementById('receipt-config')!.textContent!) as { invoice: string }

const img = document.querySelector<HTMLImageElement>('[data-qr]')
if (img) {
  try {
    const qr = 'https://esm.sh/' + 'qrcode@1.5.4'
    const { toDataURL } = await import(/* @vite-ignore */ qr)
    img.src = await toDataURL(`${location.origin}/kuitansi/${config.invoice}`, { margin: 1, width: 160 })
  } catch {
    img.alt = 'Kode QR tidak bisa dibuat'
    img.closest('.invoice-qr-card')?.classList.add('hidden')
  }
}

document.querySelector('[data-print]')?.addEventListener('click', () => window.print())
export {}

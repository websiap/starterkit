// Registers public/sw.js, which keeps the /app shell and its built files so the app opens without a connection.

const message = (worker: ServiceWorker, data: object) => new Promise<void>((resolve, reject) => {
  const channel = new MessageChannel()
  const timer = setTimeout(() => reject(new Error('Service worker tidak menjawab.')), 20_000)
  channel.port1.onmessage = ({ data: answer }) => { clearTimeout(timer); if ((answer as { ok?: boolean }).ok) resolve(); else reject(new Error('File aplikasi belum tersimpan.')) }
  worker.postMessage(data, [channel.port2])
})

/** Production builds only: the development server's modules must never be cached. */
export async function keepShell(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  await navigator.serviceWorker.register('/sw.js', { scope: '/' })
  const { active } = await navigator.serviceWorker.ready
  const assets = [
    ...performance.getEntriesByType('resource').map((entry) => entry.name),
    ...[...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((script) => script.src),
    ...[...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"],link[rel="modulepreload"]')].map((link) => link.href),
  ]
  if (active) await message(active, { type: 'POSJAGA_KEEP_SHELL', assets: [...new Set(assets)] })
}

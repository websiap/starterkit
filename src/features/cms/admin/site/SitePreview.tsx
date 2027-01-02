/** @jsxImportSource react */
// The home page with what is on screen but not saved, drawn by the server in a sandboxed frame.
import { useEffect, useState } from 'react'

export function SitePreview({ value }: { value: unknown }) {
  const body = JSON.stringify(value)
  const [html, setHtml] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const abort = new AbortController()
    // Wait for typing to stop. A plain fetch: `request` would reload every query after a POST.
    const timer = setTimeout(() => {
      fetch('/api/admin/site/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, signal: abort.signal })
        .then(async (response) => { if (!response.ok) throw new Error(); setHtml(await response.text()); setFailed(false) })
        .catch(() => { if (!abort.signal.aborted) setFailed(true) })
    }, 300)
    return () => { clearTimeout(timer); abort.abort() }
  }, [body])

  return <div className="min-w-0 space-y-2">
    <p className="text-sm font-medium">Pratinjau</p>
    {failed && <p className="text-sm text-muted-foreground" role="status">Pratinjau belum bisa dimuat. Periksa isian, lalu coba lagi.</p>}
    <iframe title="Pratinjau situs" sandbox="allow-same-origin" srcDoc={html} className="h-[32rem] w-full rounded-lg border bg-white" />
  </div>
}

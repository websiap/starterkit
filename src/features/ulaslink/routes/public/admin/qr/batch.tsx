import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { generateQrSvg, signQrCode } from '@/features/ulaslink/qr'

// A sheet of new blank QR codes to print (a page of its own, outside the /admin SPA). Each reload signs new codes.
export const GET: Handler<Env> = async (c) => {
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
  if (user.role !== 'admin') return c.redirect('/app')

  const countParam = Number(c.req.query('count') ?? 12)
  const count = Math.min(Math.max(1, isNaN(countParam) ? 12 : countParam), 60)
  const origin = new URL(c.req.url).origin

  const items = await Promise.all(
    Array.from({ length: count }, async () => {
      const id = crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      const code = await signQrCode(id, c.env.QR_SECRET)
      const url = new URL(`/q/${code}`, origin).toString()
      const svg = await generateQrSvg(url)
      return { id, code, url, svg }
    })
  )

  return c.html(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Cetak QR Massal (${count} Lembar) — UlasLink</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; color: #0f172a; padding: 1.5rem; }
    @media (max-width: 640px) { body { padding: 1rem; } }
    .bar { max-width: 1000px; margin: 0 auto 1.5rem; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 1rem; background: #fff; padding: 1rem 1.25rem; border-radius: 12px; box-shadow: 0 2px 8px rgba(0,0,0,0.06); }
    .btn { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 10px 20px; font-weight: 600; cursor: pointer; }
    .grid { max-width: 1000px; margin: 0 auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 1rem; }
    .card { background: #fff; border: 1px dashed #cbd5e1; border-radius: 12px; padding: 1.25rem 1rem; text-align: center; page-break-inside: avoid; break-inside: avoid; display: flex; flex-direction: column; align-items: center; justify-content: space-between; }
    .card-header { font-size: 0.95rem; font-weight: 700; color: #1e293b; margin-bottom: 0.2rem; }
    .card-sub { font-size: 0.72rem; color: #64748b; margin-bottom: 0.75rem; }
    .qr-box svg { width: 140px; height: 140px; display: block; margin: 0 auto; }
    .stars { font-size: 1.1rem; color: #f59e0b; margin: 0.5rem 0 0.2rem; }
    .cta { font-size: 0.8rem; font-weight: 600; color: #1e293b; }
    .card-id { font-size: 0.65rem; color: #94a3b8; font-family: monospace; margin-top: 0.75rem; }
    @media print {
      body { background: #fff; padding: 0; }
      .bar { display: none; }
      .grid { gap: 8px; }
      .card { border: 1px dashed #94a3b8; padding: 1rem 0.5rem; }
    }
  </style>
</head>
<body>
  <div class="bar">
    <div style="display:flex; align-items:center; gap: 1rem; flex-wrap: wrap;">
      <a href="/admin" style="font-size: 0.875rem; color: #64748b; text-decoration: none;">&larr; Kembali</a>
      <span style="font-size: 0.875rem; font-weight: 600; color: #b45309;">Reload = kode baru.</span>
      <select onchange="location.search = '?count=' + this.value" style="padding: 6px 12px; border-radius: 6px; border: 1px solid #cbd5e1;">
        <option value="6" ${count === 6 ? 'selected' : ''}>6 QR</option>
        <option value="12" ${count === 12 ? 'selected' : ''}>12 QR (Standar A4)</option>
        <option value="24" ${count === 24 ? 'selected' : ''}>24 QR (2 Lembar)</option>
        <option value="36" ${count === 36 ? 'selected' : ''}>36 QR (3 Lembar)</option>
      </select>
    </div>
    <button class="btn" onclick="window.print()">Cetak / Simpan PDF</button>
  </div>
  <div class="grid">
    ${items.map(item => `
      <div class="card">
        <div>
          <div class="card-header">Beri Ulasan Kami</div>
          <div class="card-sub">Scan untuk membuka Google Review</div>
          <div class="qr-box">${item.svg}</div>
          <div class="stars">★★★★★</div>
          <div class="cta">Scan & Beri Nilai</div>
        </div>
        <div class="card-id">ID: #${item.id}</div>
      </div>
    `).join('')}
  </div>
</body>
</html>`)
}

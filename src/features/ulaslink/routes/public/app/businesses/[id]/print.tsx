import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { escapeHtml } from '@/features/ulaslink/html'
import { generateQrSvg } from '@/features/ulaslink/qr'

// The printable card of one business (a page of its own, outside the /app SPA).
export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (!user) return c.redirect(`/login?next=${encodeURIComponent(c.req.path)}`)
  const business = await database(c.env).ulaslinkGetBusiness(sessionToken(c), id)
  if (!business || 'error' in business) return c.text('Tidak ditemukan', 404)
  const name = escapeHtml(business.name)
  const reviewUrl = new URL(`/r/${business.slug}`, new URL(c.req.url).origin).toString()
  const qrSvg = await generateQrSvg(reviewUrl)
  return c.html(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Desain Cetak — ${name}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #e8e8ea; display: flex; flex-direction: column; align-items: center; padding: 2rem 1rem; }
    .print-bar { margin-bottom: 1.5rem; }
    .btn { background: #16181d; color: #fff; border: none; border-radius: 8px; padding: 10px 20px; font-weight: 600; cursor: pointer; }
    .card { width: 340px; background: #fff; border-radius: 18px; border-top: 10px solid #16181d; padding: 2.2rem 1.8rem 2.4rem; text-align: center; box-shadow: 0 4px 24px rgba(0,0,0,0.12); page-break-inside: avoid; break-inside: avoid; }
    h1 { font-size: 1.25rem; margin: 0 0 0.3rem; color: #16181d; }
    p.tagline { margin: 0 0 1.6rem; color: #55585f; font-size: 0.92rem; }
    .qr-wrap { display: inline-block; padding: 0.8rem; border: 2px solid #16181d; border-radius: 12px; margin-bottom: 1.4rem; }
    .qr-wrap svg { display: block; width: 220px; height: 220px; }
    .stars { color: #16181d; font-size: 1.3rem; letter-spacing: 0.2rem; margin-bottom: 0.6rem; }
    .cta { font-size: 0.98rem; font-weight: 650; color: #16181d; }
    @media print {
      body { background: #fff; padding: 0; }
      .print-bar { display: none; }
      .card { box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="print-bar"><button class="btn" onclick="window.print()">Cetak / Simpan sebagai PDF</button></div>
  <div class="card">
    <h1>${name}</h1>
    <p class="tagline">Bagaimana pengalaman Anda hari ini?</p>
    <div class="qr-wrap">${qrSvg}</div>
    <div class="stars">★★★★★</div>
    <p class="cta">Scan & beri rating</p>
  </div>
</body>
</html>`)
}

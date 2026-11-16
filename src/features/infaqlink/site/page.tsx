import type { Context } from 'hono'
import type { Child } from 'hono/jsx'
import { Link, Script, ViteClient } from 'vite-ssr-components/hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { brandCss, pageTitle, type ResolvedBrand } from '@/features/infaqlink/brand'

/**
 * The donation pages' own document: the brand's title, social tags, icon, fonts, and colors, and their own
 * stylesheet instead of the starter's. The starter's renderer (src/renderer.tsx) serves every other page.
 * Write the `<Link>` and `<Script>` literally: vite-ssr-components finds them by scanning the source.
 */
function Document({ brand, children }: { brand: ResolvedBrand; children: Child }) {
  const css = brandCss(brand)
  return <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{pageTitle(brand)}</title>
      <meta name="description" content={brand.description} />
      <meta property="og:title" content={pageTitle(brand)} />
      <meta property="og:description" content={brand.description} />
      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={brand.productName} />
      <meta name="twitter:card" content="summary_large_image" />
      <link rel="icon" href={brand.logoVersion === null ? '/favicon.ico' : brand.logoUrl} />
      <link rel="apple-touch-icon" href={brand.logoVersion === null ? '/apple-touch-icon.png' : brand.logoUrl} />
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="" />
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&display=swap" />
      {css && <style dangerouslySetInnerHTML={{ __html: css }} />}
      <ViteClient />
      <Link href="/src/features/infaqlink/site/infaq.css" rel="stylesheet" />
    </head>
    <body>{children}</body>
  </html>
}

/** Bootstrap only public data; never embed provider credentials or administrator state. */
export async function infaqPage(c: Context<Env>, linkId?: string) {
  const db = database(c.env)
  const [brand, gate, link] = await Promise.all([
    db.infaqlinkBrand(),
    db.infaqlinkGateSettings(),
    linkId ? db.infaqlinkGetLink(linkId) : Promise.resolve(undefined),
  ])
  if (linkId && !link) c.status(404)
  c.header('Cache-Control', 'no-store')
  const data = JSON.stringify({ brand, gate, ...(linkId ? { link } : {}) }).replace(/</g, '\\u003c')
  const page = <Document brand={brand}>
    <div id="infaq-root"><p role="status">Memuat InfaqLink…</p></div>
    <script id="infaq-data" type="application/json" dangerouslySetInnerHTML={{ __html: data }} />
    <noscript>Aktifkan JavaScript untuk memilih nominal infaq atau membuka daftar materi.</noscript>
    <Script src="/src/features/infaqlink/site/infaq.tsx" />
  </Document>
  return c.html('<!DOCTYPE html>' + await page.toString())
}

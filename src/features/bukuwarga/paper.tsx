import type { Child } from 'hono/jsx'
import type { Community } from './contract'

// Printed papers (receipt, report, letter): one server-rendered page each, read on a screen and printed as it is.

const STYLE = (size: 'A4' | 'A5') => `
html{background:#f1f5f2}
body{margin:0;background:#f1f5f2;color:#1c1917;font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
.bar{display:flex;gap:.5rem;justify-content:center;padding:1rem}
.bar button{font:inherit;font-weight:600;padding:.6rem 1.1rem;border:0;border-radius:.5rem;background:#25684a;color:#fff;cursor:pointer}
.paper{box-sizing:border-box;max-width:${size === 'A4' ? '48rem' : '36rem'};margin:0 auto 2rem;padding:${size === 'A4' ? '2.5rem' : '1.5rem'};background:#fff;border:1px solid #d6d3d1;border-radius:.5rem;overflow-wrap:anywhere}
.paper h1{font-size:1.2rem;margin:0}.paper h2{font-size:1rem;margin:1.25rem 0 .25rem}.muted{color:#57534e;font-size:.9rem}
.paper dl{display:grid;grid-template-columns:8.5rem 1fr;gap:.2rem 1rem;margin:1rem 0}.paper dt{color:#57534e}.paper dd{margin:0}
.paper table{width:100%;border-collapse:collapse}.paper td,.paper th{padding:.35rem 0;border-bottom:1px solid #e7e5e4;text-align:left;font-weight:400;vertical-align:top}
.paper .r{text-align:right;white-space:nowrap;padding-left:1rem;font-variant-numeric:tabular-nums}.paper .total td{font-weight:700;border-top:2px solid #1c1917}
.void{margin:1rem 0;padding:.75rem;border:2px solid #b91c1c;border-radius:.5rem;color:#991b1b;font-weight:700;text-align:center}
.lines{white-space:pre-line}
@media (max-width:40rem){.paper{border:0;border-radius:0;padding:1.25rem}}
@media print{@page{size:${size} portrait;margin:${size === 'A4' ? '16mm' : '9mm'}}body{background:#fff;font-size:${size === 'A4' ? '11pt' : '9.5pt'}}.bar{display:none}.paper{max-width:none;margin:0;padding:0;border:0}tr,.keep{break-inside:avoid}}`

export const Paper = ({ size, children }: { size: 'A4' | 'A5'; children: Child }) => <>
  <style dangerouslySetInnerHTML={{ __html: STYLE(size) }} />
  <div class="bar"><button type="button" onclick="window.print()">Cetak atau simpan PDF</button></div>
  <main class="paper">{children}</main>
</>

export const Head = ({ community }: { community: Community }) => <header><h1>{community.name}</h1>{community.address && <p class="muted lines" style="margin:0">{community.address}</p>}</header>

/** Headers of a page behind a private link: not cached, not indexed. */
export const PRIVATE_PAGE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' } as const

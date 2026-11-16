import type { Child } from 'hono/jsx'
import { APP_NAME } from '@/app.config'
import { PublicLayout } from '@/public/layout'
import { INVOICE_RULES } from '@/features/gb/invoices/contract'
import { CALLBACK_BACKOFF_MS, CALLBACK_TIMEOUT_MS } from '@/features/gb/callbacks/contract'
import { buildDynamicQris, crc16 } from '@/features/gb/qris/emv'
import { POLL_INTERVAL_MS } from '@/features/gb/gobiz/contract'
import { LANGUAGES, PAID_CALLBACK_EXAMPLE, createAndPoll, moreCalls, verifyCallback } from '@/features/gb/guide/snippets'

// The public integration guide (/panduan). Every value shown comes from the code it describes (limits,
// timers, payload shapes), and the examples use the host the page is served from, so they can be copied.

const tlv = (tag: string, value: string) => tag + String(value.length).padStart(2, '0') + value
const SAMPLE_STATIC = (() => {
  const body = tlv('00', '01') + tlv('01', '11') + tlv('26', tlv('00', 'ID.CO.QRIS.WWW') + tlv('01', '936009153456789012') + tlv('02', 'UMI')) +
    tlv('52', '5411') + tlv('53', '360') + tlv('58', 'ID') + tlv('59', 'Warung Barokah') + tlv('60', 'Jakarta') + '6304'
  return body + crc16(body).toString(16).toUpperCase().padStart(4, '0')
})()

const BASE = 86500
const CODE = 50
const TOTAL = BASE + CODE
const rupiah = (n: number) => 'Rp' + n.toLocaleString('id-ID')
const minutes = (ms: number) => ms >= 3_600_000 ? `${ms / 3_600_000} jam` : `${ms / 60_000} menit`

const Code = ({ title, children }: { title?: string; children: string }) =>
  <figure class="code">{title && <figcaption>{title}</figcaption>}<pre><code>{children.trim()}</code></pre></figure>

const Section = ({ id, number, title, lead, children }: { id: string; number: number; title: string; lead: string; children: Child }) =>
  <section id={id} class="guide-section">
    <h2><span class="guide-number">{number}</span>{title}</h2>
    <p class="guide-lead">{lead}</p>
    {children}
  </section>

const Steps = ({ items }: { items: [string, Child][] }) =>
  <ol class="guide-steps">{items.map(([title, body]) => <li><strong>{title}</strong><span>{body}</span></li>)}</ol>

export function Guide({ origin }: { origin: string }) {
  const host = new URL(origin).host
  const invoice = {
    id: 'inv-8f3k2a7q9x1m', status: 'pending', amount: TOTAL, base_amount: BASE, unique_code: CODE, label: 'Order 231',
    qr_payload: buildDynamicQris(SAMPLE_STATIC, TOTAL), expires_at: '2026-10-21T10:45:00.000Z', paid_at: null,
  }
  const json = (value: unknown) => JSON.stringify(value, null, 2)
  const retries = CALLBACK_BACKOFF_MS.map(minutes).join(', ')

  return <PublicLayout>
    <main class="guide">
      <header class="guide-hero">
        <p class="eyebrow">PANDUAN INTEGRASI</p>
        <h1>Terima QRIS di website Anda.</h1>
        <p>{APP_NAME} adalah jembatan yang hanya mencatat pembayaran. Uang pembeli masuk langsung ke outlet GoBiz Anda; tidak ada dana yang singgah di sini. Bridge membuat tagihan, membaca mutasi outlet, mencocokkan pembayaran yang masuk, lalu memberi tahu server Anda.</p>
        <p class="guide-note">API-nya sama dengan kriskris.id: path, header, tanda tangan, dan callback. Integrasi kriskris cukup mengganti alamat server, API key, dan secret.</p>
      </header>

      <nav class="guide-toc" aria-label="Daftar isi">
        <a href="#persiapan">1. Persiapan</a><a href="#tagihan">2. Buat tagihan</a><a href="#status">3. Status &amp; error</a><a href="#callback">4. Callback</a><a href="#kriskris">5. Pindah dari kriskris</a>
      </nav>

      <Section id="persiapan" number={1} title="Persiapan" lead="Semua diatur dari dashboard. Satu koneksi GoBiz dan satu QRIS untuk seluruh bridge; satu merchant untuk satu website atau toko.">
        <Steps items={[
          ['Sambungkan GoBiz', <>Di <a href="/admin/connection">Koneksi GoBiz</a>, login akun GoBiz outlet dengan OTP lewat SMS atau email dan password. Akun dengan satu outlet langsung terpilih. Password tidak disimpan.</>],
          ['Isi QRIS statis', 'Di halaman yang sama, unggah gambar QRIS statis outlet (stiker, poster, atau unduhan GoBiz), atau tempel teks payload-nya.'],
          ['Buat merchant', <>Masuk ke <a href="/admin/merchants">dashboard</a>, lalu tekan Merchant baru.</>],
          ['Buat API key', 'Di tab Umum merchant. API key dan API secret hanya tampil sekali; simpan di server Anda.'],
          ['Pasang callback', 'Isi callback URL, buat callback secret, lalu tekan Kirim test.ping. Server Anda harus membalas 2xx.'],
        ]} />
        <p>Selama outlet belum tersambung atau sesi GoBiz berakhir, API menjawab <code>422 gobiz_offline</code>.</p>
        <p>Tanpa website pun bisa: buat <strong>tagihan manual</strong> dari tab Tagihan, lalu kirim link bayarnya (<code>/bayar/inv-…</code>) ke pembeli. Tagihan manual tidak mengirim callback. Contoh kode di panduan ini juga ada di dashboard, tepat di tempat Anda membutuhkannya.</p>
      </Section>

      <Section id="tagihan" number={2} title="Buat tagihan" lead="Server Anda membuat tagihan lewat API, lalu menampilkan qr_payload sebagai kode QR. Nominalnya sudah pasti, jadi pembeli tinggal scan dan bayar.">
        <h3>Tanda tangan</h3>
        <p>Setiap request wajib membawa <code>X-API-Key</code>, <code>X-Kriskris-Timestamp</code> (RFC 3339, selisih maksimal 5 menit dari jam server), dan <code>X-Kriskris-Signature</code>. Signature adalah HMAC-SHA256 dengan API secret sebagai kunci, dikirim sebagai <code>v1=hex</code>, atas 5 baris yang digabung dengan baris baru:</p>
        <Code>{`
timestamp        2026-10-21T10:30:00Z
METHOD           POST
path             /api/v1/external/invoices
query mentah     (baris kosong bila tanpa query)
hex(sha256(body))
`}</Code>
        <p>Batas 60 request per menit per API key.</p>

        <p>Fungsi <code>bridge</code> di bawah menandatangani dan mengirim satu request. Simpan key dan secret di variabel lingkungan <code>BRIDGE_API_KEY</code> dan <code>BRIDGE_API_SECRET</code>.</p>
        {LANGUAGES.map(({ id, label }) => <Code title={`Buat & pantau tagihan (${label})`}>{createAndPoll(id, { origin })}</Code>)}
        <Code title="Respons 201">{json({ ok: true, data: invoice })}</Code>

        <h3>Aturan nominal dan label</h3>
        <ul class="guide-list">
          <li>Nominal bilangan bulat, minimal {rupiah(INVOICE_RULES.minAmount)}. Batas atas mengikuti kebijakan GoPay Merchant untuk outlet Anda.</li>
          <li>Label opsional, maksimal {INVOICE_RULES.labelMax} karakter.</li>
          <li>Kode unik {INVOICE_RULES.codeMin}–{INVOICE_RULES.codeMin + INVOICE_RULES.codeCount - 1} dipilih acak. Pembeli membayar <code>amount</code> = <code>base_amount</code> + <code>unique_code</code> (contoh: {rupiah(BASE)} + {CODE} = {rupiah(TOTAL)}); dari total inilah pembayaran dicocokkan.</li>
          <li>Satu total pending per outlet. Bila seluruh {INVOICE_RULES.codeCount} kode untuk nominal yang sama sedang dipakai, API menjawab <code>422 duplicate_pending</code>; ulangi sebentar lagi.</li>
          <li>Tagihan berlaku {minutes(INVOICE_RULES.ttlMs)}, lalu statusnya menjadi <code>expired</code>.</li>
        </ul>
      </Section>

      <Section id="status" number={3} title="Status & error" lead="Tunggu callback, atau cek status berkala bila server Anda tidak bisa menerima callback.">
        <Code title="Endpoint (auth yang sama)">{`
GET  /api/v1/external/invoices/{id}                     satu tagihan
GET  /api/v1/external/invoices/status?ids=inv-a,inv-b   sampai ${INVOICE_RULES.batchMax} tagihan, urut sesuai ids
POST /api/v1/external/invoices/{id}/cancel              batalkan tagihan pending
`}</Code>
        {LANGUAGES.map(({ id, label }) => <Code title={`Panggilan lain (${label}, pakai fungsi bridge)`}>{moreCalls(id)}</Code>)}
        <p>Status tagihan: <code>pending</code>, <code>paid</code>, <code>expired</code>, <code>cancelled</code>. Membatalkan tagihan yang sudah lunas tidak mengubah apa pun; responsnya tetap <code>paid</code>. Pada batch, id yang tidak dikenal atau milik merchant lain dikembalikan sebagai <code>{'{"id": "…", "found": false}'}</code>; query <code>ids</code> ikut ditandatangani sebagai baris ke-4.</p>
        <p>Bridge membaca mutasi outlet sekitar setiap {POLL_INTERVAL_MS / 1000} detik selama ada tagihan pending. Cek status lebih sering dari itu tidak membuatnya lebih cepat; berhenti saat status sudah final.</p>
        <table class="guide-table">
          <thead><tr><th>HTTP</th><th>error</th><th>Arti</th></tr></thead>
          <tbody>
            <tr><td>400</td><td><code>invalid_json</code>, <code>amount_required</code>, <code>invalid_label</code>, <code>label_too_long</code>, <code>ids_required</code>, <code>too_many_ids</code></td><td>Request tidak valid.</td></tr>
            <tr><td>401</td><td><code>invalid_api_key</code>, <code>timestamp_out_of_range</code>, <code>invalid_signature</code></td><td>Key salah atau nonaktif, jam server Anda melenceng, atau signature salah.</td></tr>
            <tr><td>404</td><td><code>invoice_not_found</code></td><td>Tagihan tidak ada atau bukan milik key ini.</td></tr>
            <tr><td>422</td><td><code>invalid_amount</code>, <code>duplicate_pending</code>, <code>gobiz_offline</code></td><td>Kondisi bisnis; kodenya juga ada di <code>data.code</code>.</td></tr>
            <tr><td>429</td><td><code>rate_limited</code></td><td>Lewat 60 request/menit. Tunggu <code>data.retry_after</code> detik (juga header <code>Retry-After</code>).</td></tr>
          </tbody>
        </table>
        <p>Semua respons memakai amplop <code>{'{"ok": true, "data": …}'}</code> atau <code>{'{"ok": false, "error": "…"}'}</code>.</p>
      </Section>

      <Section id="callback" number={4} title="Callback" lead="Saat tagihan lunas atau kedaluwarsa, bridge mengirim POST JSON bertanda tangan ke callback URL merchant.">
        <Code title="invoice.paid">{`
POST /webhook/kriskris
X-Kriskris-Event: invoice.paid
X-Kriskris-Delivery: 9f2c1a40-7b1e-4c9a-8d3f-2e6a5b4c7d81
X-Kriskris-Signature: sha256=<hex>
Content-Type: application/json

${json(PAID_CALLBACK_EXAMPLE)}
`}</Code>
        <p>Callback hanya dikirim untuk tagihan yang dibuat lewat API. <code>invoice.expired</code> berisi field yang sama tanpa <code>paid_at</code>, dengan <code>status: "expired"</code>. <code>test.ping</code> (dari tombol di dashboard) berisi <code>event</code>, <code>delivery_id</code>, <code>merchant_id</code>, dan <code>ts</code>. Di semua event, <code>amount</code> adalah total yang dibayar pembeli.</p>
        <h3>Verifikasi dan balasan</h3>
        <p>Hitung HMAC-SHA256 atas <strong>body mentah</strong> dengan callback secret, lalu cocokkan dengan header <code>X-Kriskris-Signature</code> (format <code>sha256=hex</code>). Balas 2xx dalam {CALLBACK_TIMEOUT_MS / 1000} detik. Redirect tidak diikuti. Bila gagal, kami coba ulang {CALLBACK_BACKOFF_MS.length} kali dengan jeda {retries}, memakai <code>delivery_id</code> yang sama. Simpan <code>delivery_id</code> yang sudah diproses dan abaikan duplikatnya. Cocokkan juga <code>amount</code> dengan total pesanan Anda sebelum menandainya lunas.</p>
        <Code title="Verifikasi (PHP)">{verifyCallback('php')}</Code>
        <Code title="Verifikasi (Node.js)">{verifyCallback('node')}</Code>
        <p>Riwayat pengiriman dan tombol kirim ulang ada di tab Callback pada dashboard.</p>
      </Section>

      <Section id="kriskris" number={5} title="Pindah dari kriskris" lead="Kontrak API dan callback sama, jadi kode integrasi tidak perlu diubah.">
        <ul class="guide-list">
          <li>Ganti alamat server dari <code>kriskris.id</code> ke <code>{host}</code>, lalu pakai API key, API secret, dan callback secret dari dashboard ini.</li>
          <li>Tidak ada deposit atau biaya per transaksi, sehingga <code>422 quota_exceeded</code> tidak pernah muncul.</li>
          <li>Plugin WordPress kriskris memakai alamat server yang tertanam di plugin, jadi belum bisa diarahkan ke sini.</li>
        </ul>
        <p class="guide-note">{APP_NAME} tidak berafiliasi dengan Gojek, GoTo, GoPay, atau kriskris.id. Bridge memakai sesi portal GoBiz seperti dashboard web, jadi bisa berhenti bekerja bila portal berubah.</p>
      </Section>
    </main>
  </PublicLayout>
}

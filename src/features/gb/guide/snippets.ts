// Code examples for the external API, shared by the dashboard (contextual help) and /panduan, so the two never
// disagree. Pure functions: safe on client and server. Every example here was run against a local server.

import { POLL_INTERVAL_MS } from '@/features/gb/gobiz/contract'

export type Language = 'bash' | 'node' | 'php'
export const LANGUAGES: { id: Language; label: string }[] = [{ id: 'bash', label: 'bash' }, { id: 'node', label: 'Node.js' }, { id: 'php', label: 'PHP' }]

/**
 * `apiKey`/`apiSecret` are filled in only right after they are generated (the one moment the secret is
 * visible); otherwise the examples read them from environment variables.
 */
export type SnippetContext = { origin: string; apiKey?: string; apiSecret?: string }

const POLL_SECONDS = POLL_INTERVAL_MS / 1000

/** The signing helper: one function per language that sends a signed request and returns the decoded JSON. */
export function client(language: Language, { origin, apiKey, apiSecret }: SnippetContext) {
  if (language === 'bash') return `
BASE_URL="${origin}"
API_KEY="${apiKey ?? '${BRIDGE_API_KEY}'}"
API_SECRET="${apiSecret ?? '${BRIDGE_API_SECRET}'}"

# bridge METHOD PATH [BODY]  — signs and sends one request (needs openssl and curl)
bridge() {
  local method=$1 target=$2 body=\${3:-} path query ts digest canonical signature
  path=\${target%%\\?*}; query=""; [[ $target == *\\?* ]] && query=\${target#*\\?}
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  digest=$(printf '%s' "$body" | openssl dgst -sha256 | awk '{print $NF}')
  canonical=$(printf '%s\\n%s\\n%s\\n%s\\n%s' "$ts" "$method" "$path" "$query" "$digest")
  signature="v1=$(printf '%s' "$canonical" | openssl dgst -sha256 -hmac "$API_SECRET" | awk '{print $NF}')"
  curl -sS -X "$method" "$BASE_URL$target" \\
    -H "X-API-Key: $API_KEY" -H "X-Kriskris-Timestamp: $ts" -H "X-Kriskris-Signature: $signature" \\
    \${body:+-H "Content-Type: application/json" -d "$body"}
  echo
}`.trim()
  if (language === 'node') return `
import { createHash, createHmac } from 'node:crypto'

const BASE_URL = '${origin}'
const API_KEY = ${apiKey ? `'${apiKey}'` : 'process.env.BRIDGE_API_KEY'}
const API_SECRET = ${apiSecret ? `'${apiSecret}'` : 'process.env.BRIDGE_API_SECRET'}

/** Sends one signed request and returns the JSON envelope ({ok, data} or {ok: false, error}). */
async function bridge(method, path, body) {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const url = new URL(BASE_URL + path)
  const timestamp = new Date().toISOString()
  const canonical = [timestamp, method, url.pathname, url.search.slice(1), createHash('sha256').update(raw).digest('hex')].join('\\n')
  const response = await fetch(url, {
    method,
    headers: {
      'X-API-Key': API_KEY,
      'X-Kriskris-Timestamp': timestamp,
      'X-Kriskris-Signature': 'v1=' + createHmac('sha256', API_SECRET).update(canonical).digest('hex'),
      ...(raw ? { 'Content-Type': 'application/json' } : {}),
    },
    body: raw || undefined,
  })
  return response.json()
}`.trim()
  return `
<?php
const BRIDGE_URL = '${origin}';
define('BRIDGE_API_KEY', ${apiKey ? `'${apiKey}'` : "getenv('BRIDGE_API_KEY')"});
define('BRIDGE_API_SECRET', ${apiSecret ? `'${apiSecret}'` : "getenv('BRIDGE_API_SECRET')"});

/** Sends one signed request and returns the decoded envelope (['ok' => …, 'data' => …]). */
function bridge(string $method, string $path, ?array $body = null): array {
    $raw = $body === null ? '' : json_encode($body);
    $parts = parse_url($path);
    $timestamp = gmdate('Y-m-d\\TH:i:s\\Z');
    $canonical = implode("\\n", [$timestamp, $method, $parts['path'], $parts['query'] ?? '', hash('sha256', $raw)]);
    $headers = [
        'X-API-Key: ' . BRIDGE_API_KEY,
        'X-Kriskris-Timestamp: ' . $timestamp,
        'X-Kriskris-Signature: v1=' . hash_hmac('sha256', $canonical, BRIDGE_API_SECRET),
    ];
    if ($raw !== '') $headers[] = 'Content-Type: application/json';
    $ch = curl_init(BRIDGE_URL . $path);
    curl_setopt_array($ch, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true]);
    if ($raw !== '') curl_setopt($ch, CURLOPT_POSTFIELDS, $raw);
    $response = curl_exec($ch);
    curl_close($ch);
    return json_decode($response, true);
}`.trim()
}

/** Creates an invoice, shows where its QR text is, then polls until the status is final. */
export function createAndPoll(language: Language, context: SnippetContext) {
  const helper = client(language, context)
  if (language === 'bash') return `${helper}

# 1. Buat tagihan, tampilkan data.qr_payload sebagai kode QR ke pembeli.
bridge POST /api/v1/external/invoices '{"amount":86500,"label":"Order 231"}'

# 2. Cek status (ganti dengan id dari langkah 1). Ulangi tiap ${POLL_SECONDS} detik sampai paid, expired, atau cancelled.
bridge GET /api/v1/external/invoices/inv-xxxxxxxxxxxx`
  if (language === 'node') return `${helper}

// 1. Buat tagihan, lalu tampilkan invoice.qr_payload sebagai kode QR ke pembeli.
const { ok, data: invoice, error } = await bridge('POST', '/api/v1/external/invoices', { amount: 86500, label: 'Order 231' })
if (!ok) throw new Error(error)

// 2. Tanpa callback: cek tiap ${POLL_SECONDS} detik sampai statusnya final.
let status = invoice.status
while (status === 'pending') {
  await new Promise((resolve) => setTimeout(resolve, ${POLL_INTERVAL_MS}))
  status = (await bridge('GET', \`/api/v1/external/invoices/\${invoice.id}\`)).data.status
}
console.log(invoice.id, status) // paid, expired, atau cancelled`
  return `${helper}

// 1. Buat tagihan, lalu tampilkan $invoice['qr_payload'] sebagai kode QR ke pembeli.
$result = bridge('POST', '/api/v1/external/invoices', ['amount' => 86500, 'label' => 'Order 231']);
if (!$result['ok']) throw new RuntimeException($result['error']);
$invoice = $result['data'];

// 2. Tanpa callback (misalnya dari cron): cek tiap ${POLL_SECONDS} detik sampai statusnya final.
do {
    sleep(${POLL_SECONDS});
    $status = bridge('GET', '/api/v1/external/invoices/' . $invoice['id'])['data']['status'];
} while ($status === 'pending');
echo $invoice['id'] . ' ' . $status . PHP_EOL;`
}

/** Status of one invoice, many at once, and cancelling one. Uses the helper from `client`. */
export function moreCalls(language: Language, invoiceId = 'inv-xxxxxxxxxxxx') {
  if (language === 'bash') return `
# Satu tagihan
bridge GET /api/v1/external/invoices/${invoiceId}
# Sampai 50 tagihan sekaligus (query ikut ditandatangani)
bridge GET "/api/v1/external/invoices/status?ids=${invoiceId},inv-yyyyyyyyyyyy"
# Batalkan tagihan yang masih pending
bridge POST /api/v1/external/invoices/${invoiceId}/cancel`.trim()
  if (language === 'node') return `
const one = await bridge('GET', '/api/v1/external/invoices/${invoiceId}')
const many = await bridge('GET', '/api/v1/external/invoices/status?ids=${invoiceId},inv-yyyyyyyyyyyy')
const cancelled = await bridge('POST', '/api/v1/external/invoices/${invoiceId}/cancel')`.trim()
  return `
$one = bridge('GET', '/api/v1/external/invoices/${invoiceId}');
$many = bridge('GET', '/api/v1/external/invoices/status?ids=${invoiceId},inv-yyyyyyyyyyyy');
$cancelled = bridge('POST', '/api/v1/external/invoices/${invoiceId}/cancel');`.trim()
}

/** A harmless signed call to check the key and secret: asks for an id that does not exist. */
export function checkCredentials(language: Language, context: SnippetContext) {
  const helper = client(language, context)
  if (language === 'bash') return `${helper}\n\nbridge GET "/api/v1/external/invoices/status?ids=inv-cek"\n# Berhasil: {"ok":true,"data":[{"id":"inv-cek","found":false}]}`
  if (language === 'node') return `${helper}\n\nconsole.log(await bridge('GET', '/api/v1/external/invoices/status?ids=inv-cek'))\n// Berhasil: { ok: true, data: [ { id: 'inv-cek', found: false } ] }`
  return `${helper}\n\nprint_r(bridge('GET', '/api/v1/external/invoices/status?ids=inv-cek'));\n// Berhasil: ok = 1, data[0][found] = false`
}

/** Verifying a callback. bash is not a webhook runtime, so it is Node.js and PHP only. */
export function verifyCallback(language: Exclude<Language, 'bash'>) {
  if (language === 'node') return `
import { createHmac, timingSafeEqual } from 'node:crypto'

// rawBody: body mentah (string/Buffer, sebelum JSON.parse). signature: header X-Kriskris-Signature.
function verifyCallback(secret, rawBody, signature = '') {
  const expected = Buffer.from('sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex'))
  const given = Buffer.from(signature)
  return given.length === expected.length && timingSafeEqual(given, expected)
}`.trim()
  return `
<?php
// $body: body mentah; $signature: header X-Kriskris-Signature.
function verify_callback(string $secret, string $body, ?string $signature): bool {
    $expected = 'sha256=' . hash_hmac('sha256', $body, $secret);
    return hash_equals($expected, (string) $signature);
}
// Laravel: verify_callback($secret, $request->getContent(), $request->header('X-Kriskris-Signature'));
// PHP biasa: verify_callback($secret, file_get_contents('php://input'), $_SERVER['HTTP_X_KRISKRIS_SIGNATURE'] ?? null);`.trim()
}

/** The invoice.paid body a merchant's server receives (field order as sent). */
export const PAID_CALLBACK_EXAMPLE = {
  event: 'invoice.paid', delivery_id: '9f2c1a40-7b1e-4c9a-8d3f-2e6a5b4c7d81', invoice_id: 'inv-8f3k2a7q9x1m', merchant_id: 'm-7d2q8x1a',
  amount: 86550, base_amount: 86500, unique_code: 50, label: 'Order 231', status: 'paid', paid_at: '2026-10-21T10:32:11.000Z',
}

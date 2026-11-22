// Made-up data for the cf-manager prototypes. Every account, domain, IP (TEST-NET ranges), and token here is fictional.
// The prototypes keep it in memory only: reload a page to start over.
(() => {
const PERMS = [
  { key: 'tunnel', label: 'Cloudflare Tunnel', level: 'Edit', scope: 'Account', for: 'Tunnel' },
  { key: 'dns', label: 'DNS', level: 'Edit', scope: 'Zone', for: 'DNS, DNS otomatis tunnel' },
  { key: 'zone', label: 'Zone', level: 'Read', scope: 'Zone', for: 'Daftar domain (wajib)' },
  { key: 'account', label: 'Account Settings', level: 'Read', scope: 'Account', for: 'Nama akun' },
  { key: 'workers', label: 'Workers Scripts', level: 'Read', scope: 'Account', for: 'Workers, badge Worker di DNS' },
  { key: 'routes', label: 'Workers Routes', level: 'Read', scope: 'Zone', for: 'Route Workers' },
]
const ALL = PERMS.map((p) => p.key)
const OLD = ['tunnel', 'dns', 'zone', 'account'] // what the old apps asked for

const TOKENS = [
  { id: 't1', label: 'Pribadi', last4: '9QxA', perms: ALL, legacy: false, status: 'ok', verified: '23 Nov 2026 09.12' },
  { id: 't2', label: 'Toko Sinar', last4: 'k2Lm', perms: OLD, legacy: true, status: 'ok', verified: '23 Nov 2026 09.12' },
  { id: 't3', label: 'Klinik Sehat', last4: 'Pw7e', perms: OLD, legacy: true, status: 'ok', verified: '23 Nov 2026 09.12' },
  { id: 't4', label: 'Yayasan Cerah', last4: 'Zr0d', perms: ALL, legacy: false, status: 'ok', verified: '22 Nov 2026 21.40' },
  { id: 't5', label: 'Kopi Pagi', last4: 'u8Vb', perms: ['dns', 'zone', 'account'], legacy: true, status: 'ok', verified: '23 Nov 2026 09.12' },
  { id: 't6', label: 'Sekolah Tunas', last4: 'Hq3s', perms: OLD, legacy: true, status: 'expired', verified: '23 Nov 2026 09.12' },
]

const ACCOUNTS = [
  { id: 'a1', cfId: '3f9c0d2e7a1b4c5d8e9f0a1b2c3d4e5f', name: 'Pribadi', token: 't1', synced: '12 menit lalu', sync: 'ok' },
  { id: 'a2', cfId: '7b1e2f3a4c5d6e7f8a9b0c1d2e3f4a5b', name: 'Lab Pribadi', token: 't1', synced: '12 menit lalu', sync: 'ok' },
  { id: 'a3', cfId: 'c0ffee11223344556677889900aabbcc', name: 'Toko Sinar', token: 't2', synced: '12 menit lalu', sync: 'ok' },
  { id: 'a4', cfId: 'd4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9', name: 'Klinik Sehat', token: 't3', synced: '12 menit lalu', sync: 'ok' },
  { id: 'a5', cfId: 'e1e2e3e4e5e6e7e8e9e0f1f2f3f4f5f6', name: 'Yayasan Cerah', token: 't4', synced: '3 jam lalu', sync: 'ok' },
  { id: 'a6', cfId: 'a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4', name: 'Kopi Pagi', token: 't5', synced: '12 menit lalu', sync: 'partial' },
  { id: 'a7', cfId: 'b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7', name: 'Sekolah Tunas', token: 't6', synced: '2 hari lalu', sync: 'error' },
]

const ZONES = [
  { id: 'z1', account: 'a1', name: 'contoh.my.id', plan: 'Free', status: 'active' },
  { id: 'z2', account: 'a1', name: 'catatan-contoh.id', plan: 'Free', status: 'active' },
  { id: 'z3', account: 'a2', name: 'lab-contoh.dev', plan: 'Free', status: 'active' },
  { id: 'z4', account: 'a3', name: 'tokosinar-contoh.id', plan: 'Pro', status: 'active' },
  { id: 'z5', account: 'a4', name: 'kliniksehat-contoh.id', plan: 'Free', status: 'active' },
  { id: 'z6', account: 'a4', name: 'janji-klinik-contoh.id', plan: 'Free', status: 'pending' },
  { id: 'z7', account: 'a5', name: 'yayasancerah-contoh.org', plan: 'Free', status: 'active' },
  { id: 'z8', account: 'a6', name: 'kopipagi-contoh.id', plan: 'Free', status: 'active' },
  { id: 'z9', account: 'a7', name: 'sekolahtunas-contoh.sch.id', plan: 'Free', status: 'active' },
]

const TUNNELS = [
  { id: '6f2a9c1e-0b4d-4e8a-9c3f-1d2e3f4a5b6c', account: 'a1', name: 'homelab', status: 'healthy', managed: 'remote', version: 42, conns: 4,
    ingress: [
      { hostname: 'nas.contoh.my.id', path: '', service: 'http://192.168.1.10:5000' },
      { hostname: 'grafana.contoh.my.id', path: '', service: 'http://localhost:3000' },
      { hostname: 'catatan-contoh.id', path: '', service: 'http://localhost:8080' },
      { hostname: 'ssh.contoh.my.id', path: '', service: 'ssh://localhost:22' },
    ], catchAll: 'http_status:404' },
  { id: '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', account: 'a2', name: 'staging-vps', status: 'healthy', managed: 'remote', version: 7, conns: 2,
    ingress: [
      { hostname: 'api.lab-contoh.dev', path: '', service: 'http://localhost:8787' },
      { hostname: 'app.lab-contoh.dev', path: '/admin/*', service: 'http://localhost:4000' },
      { hostname: 'app.lab-contoh.dev', path: '', service: 'http://localhost:5173' },
    ], catchAll: 'http_status:404' },
  { id: '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a', account: 'a3', name: 'kasir-toko', status: 'down', managed: 'remote', version: 3, conns: 0,
    ingress: [{ hostname: 'kasir.tokosinar-contoh.id', path: '', service: 'http://localhost:9000' }], catchAll: 'http_status:404' },
  { id: '5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b', account: 'a4', name: 'server-klinik', status: 'healthy', managed: 'local', version: null, conns: 2,
    ingress: [{ hostname: 'rekam.kliniksehat-contoh.id', path: '', service: 'http://10.0.0.5:8080' }], catchAll: 'http_status:404' },
  { id: '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f', account: 'a5', name: 'donasi', status: 'healthy', managed: 'remote', version: 15, conns: 4,
    ingress: [
      { hostname: 'donasi.yayasancerah-contoh.org', path: '', service: 'http://localhost:3000' },
      { hostname: 'cms.yayasancerah-contoh.org', path: '', service: 'http://localhost:2368' },
    ], catchAll: 'http_status:404' },
]
const tunnelTarget = (t) => `${t.id}.cfargotunnel.com`

// DNS records, generated for each zone, plus the CNAMEs of tunnel hostnames.
let n = 0
const rec = (zone, type, name, content, extra = {}) => ({ id: 'r' + (++n), zone, type, name, content, proxied: ['A', 'AAAA', 'CNAME'].includes(type), ttl: 1, ...extra })
const RECORDS = []
for (const z of ZONES) {
  RECORDS.push(rec(z.id, 'A', z.name, '203.0.113.' + (10 + ZONES.indexOf(z))))
  RECORDS.push(rec(z.id, 'CNAME', 'www.' + z.name, z.name))
  RECORDS.push(rec(z.id, 'MX', z.name, 'route1.mx.cloudflare.net', { proxied: false, priority: 10 }))
  RECORDS.push(rec(z.id, 'MX', z.name, 'route2.mx.cloudflare.net', { proxied: false, priority: 20 }))
  RECORDS.push(rec(z.id, 'TXT', z.name, 'v=spf1 include:_spf.mx.cloudflare.net ~all', { proxied: false }))
  RECORDS.push(rec(z.id, 'TXT', '_dmarc.' + z.name, 'v=DMARC1; p=quarantine; rua=mailto:dmarc@' + z.name, { proxied: false }))
}
const zoneOf = (host) => ZONES.filter((z) => host === z.name || host.endsWith('.' + z.name)).sort((a, b) => b.name.length - a.name.length)[0]
for (const t of TUNNELS) for (const r of t.ingress) {
  const z = zoneOf(r.hostname)
  if (z && !RECORDS.some((x) => x.name === r.hostname && x.type === 'CNAME')) RECORDS.push(rec(z.id, 'CNAME', r.hostname, tunnelTarget(t), { tunnel: t.id }))
}
RECORDS.push(rec('z1', 'AAAA', 'v6.contoh.my.id', '2001:db8::10'))
RECORDS.push(rec('z1', 'CAA', 'contoh.my.id', '0 issue "letsencrypt.org"', { proxied: false }))
RECORDS.push(rec('z4', 'A', 'toko.tokosinar-contoh.id', '198.51.100.24'))
RECORDS.push(rec('z4', 'SRV', '_sip._tcp.tokosinar-contoh.id', '10 5 5060 sip.tokosinar-contoh.id', { proxied: false }))
RECORDS.push(rec('z7', 'A', 'lama.yayasancerah-contoh.org', '198.51.100.24', { proxied: false, ttl: 3600 }))
RECORDS.push(rec('z8', 'A', 'menu.kopipagi-contoh.id', '192.0.2.1', { worker: 'menu-kopi' }))
RECORDS.push(rec('z1', 'AAAA', 'links.contoh.my.id', '100::', { worker: 'shortlink' }))
RECORDS.push(rec('z3', 'TXT', '_cf-custom-hostname.lab-contoh.dev', 'a1b2c3d4-verify', { proxied: false }))

const WORKERS = [
  { account: 'a1', name: 'shortlink', modified: '20 Nov 2026', domains: ['links.contoh.my.id'], routes: [] },
  { account: 'a1', name: 'cf-manager', modified: '23 Nov 2026', domains: ['cf-manager.contoh.my.id'], routes: [] },
  { account: 'a1', name: 'og-image', modified: '2 Okt 2026', domains: [], routes: ['catatan-contoh.id/og/*'] },
  { account: 'a2', name: 'api-gateway', modified: '18 Nov 2026', domains: [], routes: ['api.lab-contoh.dev/v2/*'] },
  { account: 'a5', name: 'formulir-donasi', modified: '11 Nov 2026', domains: ['form.yayasancerah-contoh.org'], routes: [] },
  { account: 'a6', name: 'menu-kopi', modified: '5 Nov 2026', domains: ['menu.kopipagi-contoh.id'], routes: [], noPerm: true },
]

const ACTIVITY = [
  { id: 'l1', at: '23 Nov 2026 10.02', account: 'a1', kind: 'tunnel', action: 'Simpan ingress', target: 'homelab', detail: 'versi 41 → 42 · +1 route', before: '3 route', after: '4 route (+ ssh.contoh.my.id → ssh://localhost:22)' },
  { id: 'l2', at: '23 Nov 2026 10.02', account: 'a1', kind: 'dns', action: 'Buat record', target: 'ssh.contoh.my.id', detail: 'CNAME otomatis dari tunnel homelab', before: '—', after: 'CNAME → 6f2a9c1e-….cfargotunnel.com · proxied' },
  { id: 'l3', at: '22 Nov 2026 16.40', account: 'a3', kind: 'dns', action: 'Ubah record', target: 'toko.tokosinar-contoh.id', detail: 'content', before: 'A 198.51.100.23 · proxied', after: 'A 198.51.100.24 · proxied' },
  { id: 'l4', at: '21 Nov 2026 08.15', account: 'a5', kind: 'dns', action: 'Hapus record', target: 'uji.yayasancerah-contoh.org', detail: 'dihapus manual', before: 'CNAME → uji-lama.pages.dev · proxied', after: '—' },
  { id: 'l5', at: '20 Nov 2026 19.30', account: null, kind: 'token', action: 'Impor token', target: '20 token', detail: 'dari D1 cf-tunnel-manager-db', before: '—', after: '19 OK · 1 kedaluwarsa' },
]

window.CF = { PERMS, ALL, TOKENS, ACCOUNTS, ZONES, TUNNELS, RECORDS, WORKERS, ACTIVITY, tunnelTarget, zoneOf,
  account: (id) => ACCOUNTS.find((a) => a.id === id),
  token: (id) => TOKENS.find((t) => t.id === id),
  zone: (id) => ZONES.find((z) => z.id === id),
  tunnel: (id) => TUNNELS.find((t) => t.id === id),
  // Permissions an account has through its token (an expired token has none).
  can: (accountId, perm) => { const a = ACCOUNTS.find((x) => x.id === accountId), t = a && TOKENS.find((x) => x.id === a.token); return !!t && t.status === 'ok' && t.perms.includes(perm) },
  // The pre-filled "create token" link with the six permissions (SPEC "Tokens and accounts").
  tokenLink: 'https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=' + encodeURIComponent(JSON.stringify([
    { key: 'argotunnel', type: 'edit' }, { key: 'dns', type: 'edit' }, { key: 'zone', type: 'read' },
    { key: 'account_settings', type: 'read' }, { key: 'workers_scripts', type: 'read' }, { key: 'workers_routes', type: 'read' },
  ])) + '&name=CF%20Manager&accountId=*&zoneId=all',
}
})()

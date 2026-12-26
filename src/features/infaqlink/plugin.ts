// InfaqLink (docs/infaqlink): donation links with Duitku payments. Its migrations, its Durable Object RPC methods
// (each delegates to server.ts, which takes the object's state and env first), the payment-status sockets, and the
// alarm that expires due payments. Writes run inside the backup write lock (src/server/plugin.ts). createPayment,
// handleCallback, and recheckTransaction may call Duitku while holding a write slot, so a backup waits for those calls.
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as infaq from './server'

/** The arguments of a server.ts operation after the object's state and env. */
type Args<T extends (...args: never[]) => unknown> = Parameters<T> extends [DurableObjectState, Cloudflare.Env, ...infer Rest] ? Rest : never

const plugin = definePlugin({
  name: 'infaqlink',
  after: ['auth', 'settings'],
  migrations: [
    { name: 'infaqlink_0001_domain', sql: `CREATE TABLE links (
     id TEXT PRIMARY KEY,
     title TEXT NOT NULL,
     url TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   );
   CREATE INDEX idx_links_url ON links(url);
   CREATE INDEX idx_links_created ON links(created_at);

   CREATE TABLE transactions (
     id TEXT PRIMARY KEY,
     link_id TEXT REFERENCES links(id),
     target_url TEXT NOT NULL DEFAULT '',
     amount INTEGER NOT NULL CHECK (amount > 0),
     flow TEXT NOT NULL CHECK (flow IN ('qris', 'pop', 'voucher')),
     status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
     reference TEXT NOT NULL DEFAULT '',
     payment_code TEXT NOT NULL DEFAULT '',
     qr_string TEXT NOT NULL DEFAULT '',
     voucher_code TEXT,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     paid_at INTEGER,
     updated_at INTEGER NOT NULL,
     ip_masked TEXT,
     country TEXT,
     city TEXT,
     region TEXT
   );
   CREATE INDEX idx_tx_created ON transactions(created_at);
   CREATE INDEX idx_tx_status_expires ON transactions(status, expires_at);
   CREATE INDEX idx_tx_link ON transactions(link_id);
   CREATE INDEX idx_tx_reference ON transactions(reference);

   CREATE TABLE payment_events (
     id INTEGER PRIMARY KEY,
     transaction_id TEXT NOT NULL,
     at INTEGER NOT NULL,
     source TEXT NOT NULL CHECK (source IN ('create', 'webhook', 'expiry', 'recheck', 'admin', 'import')),
     status_from TEXT,
     status_to TEXT,
     note TEXT NOT NULL DEFAULT '',
     raw TEXT
   );
   CREATE INDEX idx_events_tx ON payment_events(transaction_id, at);

   CREATE TABLE vouchers (
     code TEXT PRIMARY KEY,
     label TEXT NOT NULL DEFAULT '',
     max_uses INTEGER,
     used INTEGER NOT NULL DEFAULT 0,
     active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
     created_at INTEGER NOT NULL
   );

   CREATE TABLE gate_views (
     day TEXT NOT NULL,
     link_id TEXT NOT NULL DEFAULT '',
     views INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (day, link_id)
   );

   CREATE TABLE audit_log (
     id INTEGER PRIMARY KEY, at INTEGER NOT NULL, admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
     event TEXT NOT NULL, detail TEXT NOT NULL DEFAULT ''
   );
   CREATE INDEX idx_audit_at ON audit_log(at);` },
    { name: 'infaqlink_0002_archive', sql: `ALTER TABLE transactions ADD COLUMN archived_at INTEGER;` },
    // A database in use before 0.1.1 keeps the brand defaults it shows (LEGACY_BRAND in brand.ts); a new one gets neutral ones.
    { name: 'infaqlink_0003_brand_base', sql: `INSERT INTO settings (key, value, updated_at)
      SELECT 'infaq.brand_base', 'legacy', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE EXISTS (SELECT 1 FROM users) OR EXISTS (SELECT 1 FROM transactions) OR EXISTS (SELECT 1 FROM links)
        OR EXISTS (SELECT 1 FROM settings WHERE key LIKE 'infaq.%');` },
  ],
  rpc: {
    infaqlinkGetLink: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.getLink>) => infaq.getLink(state, env, ...args)),
    infaqlinkGateTarget: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.gateTarget>) => infaq.gateTarget(state, env, ...args)),
    infaqlinkListPublicLinks: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.listPublicLinks>) => infaq.listPublicLinks(state, env, ...args)),
    infaqlinkGateSettings: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.gateSettings>) => infaq.gateSettings(state, env, ...args)),
    infaqlinkBrand: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.brand>) => infaq.brand(state, env, ...args)),
    infaqlinkBrandLogo: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.brandLogo>) => infaq.brandLogo(state, env, ...args)),
    infaqlinkPaymentStatus: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.paymentStatus>) => infaq.paymentStatus(state, env, ...args)),
    infaqlinkDashboard: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.dashboard>) => infaq.dashboard(state, env, ...args)),
    infaqlinkLinkReport: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.linkReport>) => infaq.linkReport(state, env, ...args)),
    infaqlinkListTransactions: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.listTransactions>) => infaq.listTransactions(state, env, ...args)),
    infaqlinkTransaction: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.transaction>) => infaq.transaction(state, env, ...args)),
    infaqlinkExportTransactions: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.exportTransactions>) => infaq.exportTransactions(state, env, ...args)),
    infaqlinkArchivableExpired: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.archivableExpired>) => infaq.archivableExpired(state, env, ...args)),
    infaqlinkAdminListLinks: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.adminListLinks>) => infaq.adminListLinks(state, env, ...args)),
    infaqlinkListVouchers: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.listVouchers>) => infaq.listVouchers(state, env, ...args)),
    infaqlinkListAudit: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.listAudit>) => infaq.listAudit(state, env, ...args)),
    infaqlinkInfaqSettings: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.infaqSettings>) => infaq.infaqSettings(state, env, ...args)),
    infaqlinkTestDuitku: read(({ state, env }: RpcContext, ...args: Args<typeof infaq.testDuitku>) => infaq.testDuitku(state, env, ...args)),
    infaqlinkGateView: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.gateView>) => infaq.gateView(state, env, ...args)),
    infaqlinkCreatePayment: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.createPayment>) => infaq.createPayment(state, env, ...args)),
    infaqlinkHandleCallback: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.handleCallback>) => infaq.handleCallback(state, env, ...args)),
    infaqlinkArchiveExpired: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.archiveExpired>) => infaq.archiveExpired(state, env, ...args)),
    infaqlinkCancelTransaction: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.cancelTransaction>) => infaq.cancelTransaction(state, env, ...args)),
    infaqlinkRecheckTransaction: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.recheckTransaction>) => infaq.recheckTransaction(state, env, ...args)),
    infaqlinkCreateLink: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.createLink>) => infaq.createLink(state, env, ...args)),
    infaqlinkUpdateLink: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.updateLink>) => infaq.updateLink(state, env, ...args)),
    infaqlinkCreateVoucher: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.createVoucher>) => infaq.createVoucher(state, env, ...args)),
    infaqlinkSetVoucherActive: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.setVoucherActive>) => infaq.setVoucherActive(state, env, ...args)),
    infaqlinkSaveGateSettings: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.saveGateSettings>) => infaq.saveGateSettings(state, env, ...args)),
    infaqlinkSaveHosts: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.saveHosts>) => infaq.saveHosts(state, env, ...args)),
    infaqlinkSaveBrandSettings: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.saveBrandSettings>) => infaq.saveBrandSettings(state, env, ...args)),
    infaqlinkSaveBrandLogo: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.saveBrandLogo>) => infaq.saveBrandLogo(state, env, ...args)),
    infaqlinkSaveDuitku: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.saveDuitku>) => infaq.saveDuitku(state, env, ...args)),
    infaqlinkImportBatch: write(({ state, env }: RpcContext, ...args: Args<typeof infaq.importBatch>) => infaq.importBatch(state, env, ...args)),
  },
  // Clients ping every so often; the runtime answers without waking the object.
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  // The payment-status socket built by routes/api/payment-status/[id]/ws.ts; it only reads.
  fetch: ({ state, env }, request) => new URL(request.url).pathname.startsWith('/api/payment-status/') ? infaq.fetch(state, env, request) : null,
  // Clients only send 'ping', answered by the auto-response.
  webSocketMessage: () => {},
  webSocketClose: ({ state, env }, socket, code) => infaq.webSocketClose(state, env, socket, code),
  // Expires due payments and tells their sockets.
  alarm: ({ state, env, write: step }) => step(() => infaq.alarm(state, env)),
  // Duitku's payment callback: a form post from Duitku's servers, checked by its signature (routes/api/webhook/duitku.ts).
  serverApi: { prefix: '/api/webhook/duitku' },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}

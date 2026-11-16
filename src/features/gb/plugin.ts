// QRIS Bridge (docs/qris-bridge): merchants, invoices, callbacks, and the GoBiz connection. Its migrations (named
// `gb_` from before plugins), its Durable Object RPC methods, the alarm that polls GoBiz and sends callbacks, and the
// live-update sockets. Logic lives in the folders below; each entry only delegates. Writes run inside the backup
// write lock (src/server/plugin.ts); the alarm and the test ping take it per step, never around a network call.
import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as merchants from './merchants/server'
import * as invoices from './invoices/server'
import * as callbacks from './callbacks/server'
import * as gobiz from './gobiz/server'
import * as overview from './overview/server'
import type { GobizOutlet } from './gobiz/contract'
import type { MerchantInput } from './merchants/contract'
import type { InvoiceInput } from './invoices/contract'
import * as bridge from './bridge'
import * as live from './live/server'

/** After a write: point the alarm at the next due work and push recorded changes to open WebSockets. Inside the lock. */
async function done<T>({ storage, state }: RpcContext, result: T) {
  await bridge.scheduleAlarm(storage)
  live.flush(state)
  return result
}

const plugin = definePlugin({
  name: 'gb',
  after: ['auth', 'settings'],
  migrations: [
    {
      name: 'gb_0001_bridge',
      sql: `CREATE TABLE gb_merchants (
    id TEXT PRIMARY KEY CHECK(id GLOB 'm-*'),
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
    api_key_hash TEXT UNIQUE,
    api_key_prefix TEXT,
    api_secret_sealed TEXT,
    callback_url TEXT CHECK(callback_url IS NULL OR length(callback_url) <= 500),
    callback_secret_sealed TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX gb_merchants_created ON gb_merchants(created_at);
  -- Where payments land, one row for the whole bridge: the outlet's static QRIS payload and the GoBiz outlet whose
  -- transactions are read. Merchants (websites) only issue invoices; they all share this.
  CREATE TABLE gb_connection (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    qris_payload TEXT CHECK(qris_payload IS NULL OR length(qris_payload) <= 512),
    outlet_id TEXT,
    outlet_name TEXT,
    updated_at INTEGER NOT NULL
  );
  INSERT INTO gb_connection (id, updated_at) VALUES (1, 0);
  CREATE TABLE gb_invoices (
    id TEXT PRIMARY KEY CHECK(id GLOB 'inv-*'),
    merchant_id TEXT NOT NULL REFERENCES gb_merchants(id) ON DELETE CASCADE,
    outlet_id TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 64),
    base_amount INTEGER NOT NULL CHECK(base_amount > 0),
    unique_code INTEGER NOT NULL CHECK(unique_code BETWEEN 10 AND 99),
    total INTEGER NOT NULL,
    qr_payload TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'paid', 'expired', 'cancelled')),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    paid_at INTEGER,
    matched_tx_id TEXT UNIQUE
  );
  CREATE INDEX gb_invoices_pending ON gb_invoices(status, outlet_id, total);
  CREATE INDEX gb_invoices_expiry ON gb_invoices(status, expires_at);
  CREATE INDEX gb_invoices_merchant ON gb_invoices(merchant_id, created_at DESC);
  CREATE TABLE gb_callbacks (
    delivery_id TEXT PRIMARY KEY,
    merchant_id TEXT NOT NULL REFERENCES gb_merchants(id) ON DELETE CASCADE,
    invoice_id TEXT,
    event TEXT NOT NULL CHECK(event IN ('invoice.paid', 'invoice.expired', 'test.ping')),
    payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER,
    delivered_at INTEGER,
    last_status INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX gb_callbacks_due ON gb_callbacks(next_attempt_at) WHERE delivered_at IS NULL;
  CREATE INDEX gb_callbacks_merchant ON gb_callbacks(merchant_id, created_at DESC);
  CREATE TABLE gb_rate_limits (
    key TEXT PRIMARY KEY,
    window_start INTEGER NOT NULL,
    count INTEGER NOT NULL
  );`,
    },
    {
      name: 'gb_0002_gobiz_sessions',
      sql: `CREATE TABLE gb_gobiz_sessions (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    email TEXT NOT NULL,
    access_token_sealed TEXT NOT NULL,
    refresh_token_sealed TEXT,
    outlets TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK(status IN ('active', 'expired')),
    last_error TEXT,
    last_polled_at INTEGER,
    connected_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );`,
    },
    {
      name: 'gb_0003_gobiz_otp',
      sql: `CREATE TABLE gb_gobiz_otp (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    phone TEXT NOT NULL,
    otp_token_sealed TEXT NOT NULL,
    device_id TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );`,
    },
    {
      name: 'gb_0004_invoice_source',
      sql: `ALTER TABLE gb_invoices ADD COLUMN created_via TEXT NOT NULL DEFAULT 'api' CHECK(created_via IN ('api', 'dashboard'));`,
    },
    {
      name: 'gb_0005_live_events',
      sql: `CREATE TABLE gb_live_events (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('invoice', 'callback', 'gobiz')),
    merchant_id TEXT, -- null for the GoBiz connection, which belongs to no merchant
    invoice_id TEXT,
    status TEXT
  );
  CREATE TRIGGER gb_live_invoice_insert AFTER INSERT ON gb_invoices BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id, status) VALUES ('invoice', NEW.merchant_id, NEW.id, NEW.status);
  END;
  CREATE TRIGGER gb_live_invoice_status AFTER UPDATE OF status ON gb_invoices WHEN NEW.status IS NOT OLD.status BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id, status) VALUES ('invoice', NEW.merchant_id, NEW.id, NEW.status);
  END;
  CREATE TRIGGER gb_live_callback_insert AFTER INSERT ON gb_callbacks BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id) VALUES ('callback', NEW.merchant_id, NEW.invoice_id);
  END;
  CREATE TRIGGER gb_live_callback_attempt AFTER UPDATE OF attempts, delivered_at ON gb_callbacks BEGIN
    INSERT INTO gb_live_events (kind, merchant_id, invoice_id) VALUES ('callback', NEW.merchant_id, NEW.invoice_id);
  END;
  CREATE TRIGGER gb_live_gobiz_insert AFTER INSERT ON gb_gobiz_sessions BEGIN
    INSERT INTO gb_live_events (kind, status) VALUES ('gobiz', NEW.status);
  END;
  CREATE TRIGGER gb_live_gobiz_change AFTER UPDATE OF status, last_error ON gb_gobiz_sessions
    WHEN NEW.status IS NOT OLD.status OR NEW.last_error IS NOT OLD.last_error BEGIN
    INSERT INTO gb_live_events (kind, status) VALUES ('gobiz', NEW.status);
  END;
  CREATE TRIGGER gb_live_gobiz_delete AFTER DELETE ON gb_gobiz_sessions BEGIN
    INSERT INTO gb_live_events (kind) VALUES ('gobiz');
  END;`,
    },
  ],
  // The WebSocket push queue (filled by triggers, emptied by live.flush), API rate-limit counters, and the
  // short-lived GoBiz OTP challenge (a sealed token, useless once it expires).
  rowlessTables: ['gb_live_events', 'gb_rate_limits', 'gb_gobiz_otp'],
  rpc: {
    /** The GoBiz portal values (host, app version) from the settings. The login routes run outside this object and ask here. */
    gbGobizConfig: read(({ sql }: RpcContext) => gobiz.gobizConfig(sql)),

    gbListMerchants: read(({ sql }: RpcContext) => merchants.listMerchants(sql)),
    gbGetMerchant: read(({ sql }: RpcContext, id: string) => merchants.getMerchant(sql, id)),
    gbCreateMerchant: write(({ sql }: RpcContext, id: string, input: MerchantInput, now: number) => merchants.createMerchant(sql, id, input, now)),
    gbUpdateMerchant: write(({ sql }: RpcContext, id: string, input: MerchantInput, now: number) => merchants.updateMerchant(sql, id, input, now)),
    gbDeleteMerchant: write(({ sql }: RpcContext, id: string) => merchants.deleteMerchant(sql, id)),
    gbSetApiKey: write(({ sql }: RpcContext, id: string, keyHash: string, keyPrefix: string, secretSealed: string, now: number) => merchants.setApiKey(sql, id, keyHash, keyPrefix, secretSealed, now)),
    gbSetCallbackSecret: write(({ sql }: RpcContext, id: string, secretSealed: string, now: number) => merchants.setCallbackSecret(sql, id, secretSealed, now)),
    gbMerchantForApiKey: read(({ sql }: RpcContext, keyHash: string) => merchants.merchantForApiKey(sql, keyHash)),

    gbHitRateLimit: write(({ sql }: RpcContext, key: string, now: number, limit?: number, windowMs?: number) => invoices.hitRateLimit(sql, key, now, limit, windowMs)),
    gbCreateInvoice: write((ctx: RpcContext, merchantId: string, id: string, input: InvoiceInput, now: number) => done(ctx, invoices.createInvoice(ctx.sql, merchantId, id, input, now, Math.random))),
    gbGetInvoice: read(({ sql }: RpcContext, merchantId: string, id: string) => invoices.getInvoice(sql, merchantId, id)),
    gbInvoiceStatuses: read(({ sql }: RpcContext, merchantId: string, ids: string[]) => invoices.invoiceStatuses(sql, merchantId, ids)),
    gbCancelInvoice: write((ctx: RpcContext, merchantId: string, id: string) => done(ctx, invoices.cancelInvoice(ctx.sql, merchantId, id))),
    gbListInvoices: read(({ sql }: RpcContext, merchantId: string, search: string) => invoices.listInvoices(sql, merchantId, search)),
    gbListAllInvoices: read(({ sql }: RpcContext, search: string) => invoices.listAllInvoices(sql, search)),
    gbCreateManualInvoice: write((ctx: RpcContext, merchantId: string, id: string, input: InvoiceInput) => done(ctx, invoices.createManualInvoice(ctx.sql, merchantId, id, input, Date.now(), Math.random))),
    gbGetInvoiceDetail: read(({ sql }: RpcContext, merchantId: string, id: string) => invoices.getInvoiceDetail(sql, merchantId, id)),
    gbCancelOwnInvoice: write((ctx: RpcContext, merchantId: string, id: string) => done(ctx, invoices.cancelOwnInvoice(ctx.sql, merchantId, id))),
    gbFindPublicInvoice: read(({ sql }: RpcContext, id: string) => invoices.findPublicInvoice(sql, id)),

    gbListCallbacks: read(({ sql }: RpcContext, merchantId: string, search: string) => callbacks.listCallbacks(sql, merchantId, search)),
    gbRetryCallback: write((ctx: RpcContext, merchantId: string, deliveryId: string) => done(ctx, callbacks.retryCallback(ctx.sql, merchantId, deliveryId, Date.now()))),
    /** The request to the merchant runs outside the lock; only its database steps take it. */
    gbSendTestPing: steps(async (ctx: RpcContext, merchantId: string) => {
      const result = await bridge.sendTestPing(ctx.storage, ctx.env, merchantId, ctx.write)
      return ctx.write(() => done(ctx, result))
    }),
    gbGobizSetup: read(({ sql }: RpcContext) => gobiz.getSetup(sql)),
    gbSaveGobizQris: write((ctx: RpcContext, payload: string | null) => done(ctx, gobiz.saveQris(ctx.sql, payload, Date.now()))),
    gbSaveGobizSession: write((ctx: RpcContext, account: string, accessSealed: string, refreshSealed: string | null, outlets: GobizOutlet[]) => done(ctx, gobiz.saveSession(ctx.sql, account, accessSealed, refreshSealed, outlets, Date.now()))),
    gbSaveGobizOtp: write(({ sql }: RpcContext, phone: string, tokenSealed: string, deviceId: string, expiresAt: number) => gobiz.saveOtpChallenge(sql, phone, tokenSealed, deviceId, expiresAt, Date.now())),
    gbTakeGobizOtp: write(({ sql }: RpcContext) => gobiz.takeOtpChallenge(sql, Date.now())),
    gbChooseGobizOutlet: write((ctx: RpcContext, outletId: string) => done(ctx, gobiz.chooseOutlet(ctx.sql, outletId, Date.now()))),
    gbDisconnectGobiz: write((ctx: RpcContext) => done(ctx, gobiz.disconnect(ctx.sql, Date.now()))),
    gbBridgeOverview: read(({ sql }: RpcContext) => overview.bridgeOverview(sql, Date.now())),
  },
  // Pings are answered by the runtime, so an idle socket never wakes the object.
  init: ({ state }) => live.enableAutoPong(state),
  // WebSocket upgrades built by routes/api/live.ts and the pay page's live route; the tags say what each may hear.
  fetch: ({ state }, request) => request.headers.has(live.TAGS_HEADER) ? live.accept(state, request) : null,
  /** GoBiz polling and merchant callbacks run outside the lock; each database step takes it (see bridge.ts). */
  alarm: async (ctx) => {
    await bridge.runAlarm(ctx.storage, ctx.env, ctx.write)
    await ctx.write(() => live.flush(ctx.state))
  },
  // The kriskris-compatible API: called server to server, every request signed (external/http.ts).
  serverApi: { prefix: '/api/v1/external', error: (c) => c.json({ ok: false, error: 'internal_error' }, 500) },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}

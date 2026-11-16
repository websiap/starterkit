import * as auth from './audit';
import { checkImportBatch } from './import';
import { settingsKeyUsable } from '@/features/settings/crypto';
import { parseBrandSeed, resolveBrand } from './brand';
import * as duitku from './duitku';
import * as links from './links';
import * as pay from './payments';
import * as reports from './reports';
import * as settings from './config';
import { type Sql, UserError, now, wibString } from './sql';
import * as vouchers from './vouchers';

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

/** Runs `fn`; a UserError becomes `{ ok: false, error }` (class identity does not survive RPC). */
async function guard<T extends object>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await fn()) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    throw e;
  }
}

export interface CreatePaymentInput {
  amount: number;
  link: string;
  linkId?: string | null;
  flow: pay.Flow;
  voucherCode?: string;
  origin: string;
  ipMasked: string | null;
  country: string | null;
  city: string | null;
  region: string | null;
}

/** The legacy `/api/create-payment` response body. */
export type CreatePaymentResponse = { success: boolean } & Record<string, string | boolean>;

export function getLink(ctx: DurableObjectState, env: Cloudflare.Env, id: string) {
  return links.getLink((ctx.storage.sql as unknown as Sql), id);
}

export function listPublicLinks(ctx: DurableObjectState, env: Cloudflare.Env, limit: number, offset: number) {
  return links.listPublicLinks((ctx.storage.sql as unknown as Sql), limit, offset);
}

export function gateSettings(ctx: DurableObjectState, env: Cloudflare.Env) {
  return settings.gateSettings((ctx.storage.sql as unknown as Sql));
}

export function brand(ctx: DurableObjectState, env: Cloudflare.Env) {
  return resolveBrand(settings.brandSettings((ctx.storage.sql as unknown as Sql), parseBrandSeed(env.BRAND)));
}

export function brandLogo(ctx: DurableObjectState, env: Cloudflare.Env) {
  return settings.brandLogo((ctx.storage.sql as unknown as Sql));
}

export function gateView(ctx: DurableObjectState, env: Cloudflare.Env, linkId: string | null) {
  reports.recordGateView((ctx.storage.sql as unknown as Sql), linkId);
}

export async function paymentStatus(ctx: DurableObjectState, env: Cloudflare.Env, id: string): Promise<pay.PaymentStatus> {
  const status = pay.toPaymentStatus(pay.getTx((ctx.storage.sql as unknown as Sql), id));
  if (status.flow === 'pop' && status.status === 'pending') {
    const cfg = await settings.duitkuConfig((ctx.storage.sql as unknown as Sql), env);
    if (cfg) status.popScriptUrl = cfg.popScriptUrl;
  }
  return status;
}

export async function createPayment(ctx: DurableObjectState, env: Cloudflare.Env, input: CreatePaymentInput): Promise<{ status: number; body: CreatePaymentResponse }> {
  const gate = settings.gateSettings((ctx.storage.sql as unknown as Sql));
  const amount = input.amount;
  if (!Number.isInteger(amount) || amount < gate.minAmount)
    return { status: 400, body: { success: false, error: `Minimal infaq Rp${gate.minAmount.toLocaleString('id-ID')}` } };
  if (amount > 100_000_000) return { status: 400, body: { success: false, error: 'Nominal terlalu besar.' } };
  if (input.link) {
    try { links.validUrl(input.link); } catch (e) {
      return { status: 400, body: { success: false, error: (e as Error).message } };
    }
  }
  const at = now();
  const id = pay.newOrderId(at);
  const productDetails = `Donasi ${amount.toLocaleString('id-ID')}`;
  const linkId = pay.resolveLinkId((ctx.storage.sql as unknown as Sql), input.linkId, input.link);
  const base = {
    id,
    linkId,
    targetUrl: input.link,
    amount,
    createdAt: at,
    ipMasked: input.ipMasked,
    country: input.country,
    city: input.city,
    region: input.region,
  };

  if (input.flow === 'voucher') {
    const reference = `VOUCHER-${id}`;
    try {
      ctx.storage.transactionSync(() => {
        const code = vouchers.redeemVoucher((ctx.storage.sql as unknown as Sql), input.voucherCode ?? '');
        pay.insertTransaction((ctx.storage.sql as unknown as Sql), { ...base, flow: 'voucher', status: 'paid', reference, paymentCode: 'VOUCHER', qrString: '', voucherCode: code, expiresAt: at });
      });
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      return { status: 400, body: { success: false, error: e.message } };
    }
    return { status: 200, body: { success: true, merchantOrderId: id, reference, flow: 'voucher', status: 'paid' } };
  }

  const cfg = await settings.duitkuConfig((ctx.storage.sql as unknown as Sql), env);
  if (!cfg) return { status: 503, body: { success: false, error: 'Pembayaran belum dikonfigurasi. Hubungi admin.' } };
  const callbackUrl = `${input.origin}/api/webhook/duitku`;

  if (input.flow === 'pop') {
    const expiresAt = at + gate.popExpiryMinutes * 60_000;
    const r = await duitku.createPop(cfg, {
      merchantOrderId: id,
      amount,
      productDetails,
      callbackUrl,
      returnUrl: `${input.origin}/status/${id}`,
      expiryMinutes: gate.popExpiryMinutes,
      email: settings.brandSettings((ctx.storage.sql as unknown as Sql), parseBrandSeed(env.BRAND)).donorEmail,
    });
    if (!r.ok) return { status: 502, body: { success: false, error: r.error } };
    pay.insertTransaction((ctx.storage.sql as unknown as Sql), { ...base, flow: 'pop', status: 'pending', reference: r.reference, paymentCode: '', qrString: '', expiresAt });
    await scheduleAlarm(ctx, env);
    return {
      status: 200,
      body: { success: true, merchantOrderId: id, reference: r.reference, flow: 'pop', expiresAt: wibString(expiresAt), popScriptUrl: cfg.popScriptUrl },
    };
  }

  const expiresAt = at + gate.qrisExpiryMinutes * 60_000;
  const r = await duitku.createQris(cfg, { merchantOrderId: id, amount, productDetails, callbackUrl, expiryMinutes: gate.qrisExpiryMinutes });
  if (!r.ok) return { status: 502, body: { success: false, error: r.error } };
  pay.insertTransaction((ctx.storage.sql as unknown as Sql), { ...base, flow: 'qris', status: 'pending', reference: r.reference, paymentCode: cfg.paymentMethod, qrString: r.qrString, expiresAt });
  await scheduleAlarm(ctx, env);
  return {
    status: 200,
    body: {
      success: true,
      qrString: r.qrString,
      reference: r.reference,
      amount: String(amount),
      merchantOrderId: id,
      flow: 'qris',
      expiresAt: wibString(expiresAt),
      paymentCode: cfg.paymentMethod,
    },
  };
}

export async function handleCallback(ctx: DurableObjectState, env: Cloudflare.Env, fields: Record<string, string>): Promise<{ status: number; text: string }> {
  const cfg = await settings.duitkuConfig((ctx.storage.sql as unknown as Sql), env);
  if (!cfg) return { status: 503, text: 'Not configured' };
  const f = {
    merchantCode: fields.merchantCode ?? '',
    amount: fields.amount ?? '',
    merchantOrderId: fields.merchantOrderId ?? '',
    signature: fields.signature ?? '',
  };
  if (!(await duitku.verifyCallbackSignature(f, cfg.merchantCode, cfg.webhookKeys))) {
    pay.logEvent((ctx.storage.sql as unknown as Sql), { txId: f.merchantOrderId || '-', source: 'webhook', from: null, to: null, note: 'Signature tidak valid', raw: redact(fields) });
    return { status: 400, text: 'Bad Signature' };
  }
  const out = pay.applyCallback((ctx.storage.sql as unknown as Sql), {
    merchantOrderId: f.merchantOrderId,
    amount: f.amount,
    resultCode: fields.resultCode ?? '',
    ...(fields.paymentCode ? { paymentCode: fields.paymentCode } : {}),
    ...(fields.reference ? { reference: fields.reference } : {}),
    raw: redact(fields),
  });
  if (out.kind === 'updated') await broadcast(ctx, env, f.merchantOrderId);
  if (out.kind === 'amount_mismatch') return { status: 400, text: 'Amount mismatch' };
  return { status: 200, text: 'OK' };
}

export async function scheduleAlarm(ctx: DurableObjectState, env: Cloudflare.Env) {
  const next = pay.nextExpiry((ctx.storage.sql as unknown as Sql));
  if (next === null) return;
  const cur = await ctx.storage.getAlarm();
  if (cur === null || next < cur) await ctx.storage.setAlarm(Math.max(next, now() + 1000));
}

export async function alarm(ctx: DurableObjectState, env: Cloudflare.Env) {
  const expired = pay.expireDue((ctx.storage.sql as unknown as Sql));
  for (const id of expired) await broadcast(ctx, env, id);
  const next = pay.nextExpiry((ctx.storage.sql as unknown as Sql));
  if (next !== null) await ctx.storage.setAlarm(Math.max(next, now() + 1000));
}

export async function fetch(ctx: DurableObjectState, env: Cloudflare.Env, req: Request): Promise<Response> {
  const id = new URL(req.url).searchParams.get('id') ?? '';
  if (!/^[A-Za-z0-9-]{1,40}$/.test(id)) return new Response('Invalid order id', { status: 400 });
  if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected websocket', { status: 426 });
  const pair = new WebSocketPair();
  const [client, server] = [pair[0], pair[1]];
  ctx.acceptWebSocket(server, [`tx:${id}`, 'infaqlink']);
  server.send(JSON.stringify({ type: 'status', ...(await paymentStatus(ctx, env, id)) }));
  return new Response(null, { status: 101, webSocket: client });
}

export function webSocketMessage(ctx: DurableObjectState, env: Cloudflare.Env) {
  // Clients only send 'ping', answered by the auto-response without waking the object.
}

export function webSocketClose(ctx: DurableObjectState, env: Cloudflare.Env, ws: WebSocket, code: number) {
  try {
    ws.close(code === 1005 ? 1000 : code);
  } catch {}
}

export async function broadcast(ctx: DurableObjectState, env: Cloudflare.Env, txId: string) {
  const msg = JSON.stringify({ type: 'status', ...(await paymentStatus(ctx, env, txId)) });
  const final = pay.FINAL_STATUSES.includes(pay.getTx((ctx.storage.sql as unknown as Sql), txId)?.status as pay.TxStatus);
  for (const ws of ctx.getWebSockets(`tx:${txId}`)) {
    try {
      ws.send(msg);
      if (final) ws.close(1000, 'final');
    } catch {}
  }
}

export function dashboard(ctx: DurableObjectState, env: Cloudflare.Env, range: reports.Range) {
  return {
    summary: reports.summary((ctx.storage.sql as unknown as Sql), range),
    monthly: reports.monthly((ctx.storage.sql as unknown as Sql), range),
    methods: reports.byMethod((ctx.storage.sql as unknown as Sql), range),
    amounts: reports.byAmount((ctx.storage.sql as unknown as Sql), range),
    topLinks: reports.topLinks((ctx.storage.sql as unknown as Sql), range, 8),
    daily: reports.daily((ctx.storage.sql as unknown as Sql), 30),
    views: reports.viewsTotal((ctx.storage.sql as unknown as Sql), range),
    today: reports.summary((ctx.storage.sql as unknown as Sql), { from: todayStart() }),
    recent: reports.listTransactions((ctx.storage.sql as unknown as Sql), { limit: 8 }).data,
  };
}

export function linkReport(ctx: DurableObjectState, env: Cloudflare.Env, range: reports.Range) {
  return reports.topLinks((ctx.storage.sql as unknown as Sql), range, 1000);
}

export function listTransactions(ctx: DurableObjectState, env: Cloudflare.Env, f: reports.TxFilter) {
  return reports.listTransactions((ctx.storage.sql as unknown as Sql), f);
}

export function transaction(ctx: DurableObjectState, env: Cloudflare.Env, id: string) {
  const t = reports.txDetail((ctx.storage.sql as unknown as Sql), id);
  return t ? { ...t, qr_string: '', events: pay.txEvents((ctx.storage.sql as unknown as Sql), id) } : null;
}

export function exportTransactions(ctx: DurableObjectState, env: Cloudflare.Env, f: reports.TxFilter) {
  return reports.exportTransactions((ctx.storage.sql as unknown as Sql), f);
}

export function archivableExpired(ctx: DurableObjectState, env: Cloudflare.Env) {
  return pay.archivableCount((ctx.storage.sql as unknown as Sql));
}

export function archiveExpired(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number) {
  return guard(() => {
    const archived = pay.archiveExpired((ctx.storage.sql as unknown as Sql));
    if (archived > 0) auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'transaction.archive_expired', `${archived} transaksi kedaluwarsa diarsipkan`);
    return { archived };
  });
}

export function cancelTransaction(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, id: string, reason: string) {
  return guard(() => {
    const t = pay.cancelByAdmin((ctx.storage.sql as unknown as Sql), id, reason);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'transaction.cancel', `${id}: ${reason.trim()}`);
    void broadcast(ctx, env, id);
    return { status: t.status };
  });
}

export async function recheckTransaction(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, id: string) {
  return guard(async () => {
    const t = pay.getTx((ctx.storage.sql as unknown as Sql), id);
    if (!t) throw new UserError('Transaksi tidak ditemukan.');
    if (t.flow === 'voucher') throw new UserError('Transaksi voucher tidak ada di Duitku.');
    const cfg = await settings.duitkuConfig((ctx.storage.sql as unknown as Sql), env);
    if (!cfg) throw new UserError('Kredensial Duitku belum diatur.');
    const r = await duitku.checkTransaction(cfg, id);
    if (!r.ok) throw new UserError(r.error);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'transaction.recheck', `${id}: ${r.statusCode} ${r.statusMessage}`);
    if (r.statusCode === '01') {
      pay.logEvent((ctx.storage.sql as unknown as Sql), { txId: id, source: 'recheck', from: t.status, to: t.status, note: `Duitku: ${r.statusMessage || 'masih diproses'}`, raw: r.raw });
      return { duitku: r.statusMessage || 'Masih diproses', status: t.status };
    }
    const out = pay.applyCallback(
      (ctx.storage.sql as unknown as Sql),
      { merchantOrderId: id, amount: r.amount || String(t.amount), resultCode: r.statusCode === '00' ? '00' : '02', reference: r.reference, raw: r.raw as Record<string, string> },
      'recheck'
    );
    if (out.kind === 'updated') await broadcast(ctx, env, id);
    return { duitku: r.statusMessage, status: pay.getTx((ctx.storage.sql as unknown as Sql), id)!.status };
  });
}

export function adminListLinks(ctx: DurableObjectState, env: Cloudflare.Env, f: Parameters<typeof links.adminListLinks>[1]) {
  return links.adminListLinks((ctx.storage.sql as unknown as Sql), f);
}

export function createLink(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, input: { id?: string; title: string; url: string }) {
  return guard(() => {
    const link = links.createLink((ctx.storage.sql as unknown as Sql), input);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'link.create', `${link.id} ${link.title}`);
    return { link };
  });
}

export function updateLink(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, id: string, input: { title?: string; url?: string; active?: boolean }) {
  return guard(() => {
    const link = links.updateLink((ctx.storage.sql as unknown as Sql), id, input);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'link.update', `${id} ${JSON.stringify(input)}`);
    return { link };
  });
}

export function listVouchers(ctx: DurableObjectState, env: Cloudflare.Env) {
  return vouchers.listVouchers((ctx.storage.sql as unknown as Sql));
}

export function createVoucher(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, input: { code?: string; label?: string; maxUses?: number | null }) {
  return guard(() => {
    const voucher = vouchers.createVoucher((ctx.storage.sql as unknown as Sql), input);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'voucher.create', voucher.code);
    return { voucher };
  });
}

export function setVoucherActive(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, code: string, active: boolean) {
  return guard(() => {
    const voucher = vouchers.setVoucherActive((ctx.storage.sql as unknown as Sql), code, active);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, active ? 'voucher.activate' : 'voucher.deactivate', code);
    return { voucher };
  });
}

export function listAudit(ctx: DurableObjectState, env: Cloudflare.Env, f: { limit?: number; offset?: number; event?: string }) {
  return auth.listAudit((ctx.storage.sql as unknown as Sql), f);
}

export function infaqSettings(ctx: DurableObjectState, env: Cloudflare.Env) {
  return { gate: settings.gateSettings((ctx.storage.sql as unknown as Sql)), brand: brand(ctx, env), duitku: settings.duitkuPublic((ctx.storage.sql as unknown as Sql), env), settingsKeyReady: settingsKeyUsable(env.SETTINGS_KEY) };
}

export function saveGateSettings(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, input: unknown) {
  return guard(() => {
    const gate = settings.checkGate(input);
    settings.putSetting((ctx.storage.sql as unknown as Sql), 'gate', JSON.stringify(gate));
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'settings.gate', JSON.stringify(gate));
    return { gate };
  });
}

export function saveBrandSettings(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, input: unknown) {
  return guard(() => {
    const brand = settings.saveBrand((ctx.storage.sql as unknown as Sql), input, parseBrandSeed(env.BRAND));
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'settings.brand', `${brand.nameMain}${brand.nameAccent}`);
    return { brand: resolveBrand(brand) };
  });
}

export function saveBrandLogo(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, dataUrl: unknown) {
  return guard(() => {
    const brand = dataUrl === null ? settings.clearBrandLogo((ctx.storage.sql as unknown as Sql), parseBrandSeed(env.BRAND)) : settings.saveBrandLogo((ctx.storage.sql as unknown as Sql), dataUrl, parseBrandSeed(env.BRAND));
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'settings.logo', dataUrl === null ? 'logo bawaan' : 'logo diganti');
    return { brand: resolveBrand(brand) };
  });
}

export function saveDuitku(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, password: string, input: unknown) {
  return guard(async () => {
    await auth.confirmPassword((ctx.storage.sql as unknown as Sql), env.AUTH_PEPPER, adminId, password);
    const i = settings.checkDuitkuInput(input);
    const current = await settings.duitkuConfig((ctx.storage.sql as unknown as Sql), env);
    const apiKey = i.apiKey || current?.apiKey;
    if (!apiKey) throw new UserError('Isi API key.');
    const test = await duitku.testCredentials({ merchantCode: i.merchantCode, apiKey, baseUrl: settings.DUITKU_URLS[i.mode].baseUrl });
    if (!test.ok) throw new UserError(`Uji koneksi gagal: ${test.error}. Kredensial tidak disimpan.`);
    const { keyChanged } = await settings.saveDuitku((ctx.storage.sql as unknown as Sql), env, i);
    auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'settings.duitku', `merchant ${i.merchantCode}, mode ${i.mode}${keyChanged ? ', API key diganti' : ''}`);
    return { duitku: settings.duitkuPublic((ctx.storage.sql as unknown as Sql), env) };
  });
}

export function testDuitku(ctx: DurableObjectState, env: Cloudflare.Env, input: unknown) {
  return guard(async () => {
    const i = settings.checkDuitkuInput(input);
    const apiKey = i.apiKey || (await settings.duitkuConfig((ctx.storage.sql as unknown as Sql), env))?.apiKey;
    if (!apiKey) throw new UserError('Isi API key.');
    const r = await duitku.testCredentials({ merchantCode: i.merchantCode, apiKey, baseUrl: settings.DUITKU_URLS[i.mode].baseUrl });
    if (!r.ok) throw new UserError(r.error);
    return {};
  });
}

export async function importBatch(ctx: DurableObjectState, env: Cloudflare.Env, adminId: number, batch: { links?: Record<string, unknown>[]; transactions?: Record<string, unknown>[]; events?: Record<string, unknown>[] }) {
  batch = checkImportBatch(batch);
  const counts = { links: 0, transactions: 0, events: 0 };
  ctx.storage.transactionSync(() => {
    for (const l of batch.links ?? []) {
      (ctx.storage.sql as unknown as Sql).exec(
        'INSERT INTO links (id, title, url, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET title=excluded.title, url=excluded.url, active=excluded.active, created_at=excluded.created_at, updated_at=excluded.updated_at',
        l.id, l.title, l.url, l.active ?? 1, l.created_at, l.updated_at
      );
      counts.links++;
    }
    for (const t of batch.transactions ?? []) {
      (ctx.storage.sql as unknown as Sql).exec(
        `INSERT INTO transactions (id, link_id, target_url, amount, flow, status, reference, payment_code, qr_string, voucher_code,
           created_at, expires_at, paid_at, updated_at, ip_masked, country, city, region, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET link_id=excluded.link_id, target_url=excluded.target_url, amount=excluded.amount, flow=excluded.flow, status=excluded.status, reference=excluded.reference, payment_code=excluded.payment_code, qr_string=excluded.qr_string, voucher_code=excluded.voucher_code, created_at=excluded.created_at, expires_at=excluded.expires_at, paid_at=excluded.paid_at, updated_at=excluded.updated_at, ip_masked=excluded.ip_masked, country=excluded.country, city=excluded.city, region=excluded.region, archived_at=excluded.archived_at`,
        t.id, t.link_id ?? null, t.target_url ?? '', t.amount, t.flow, t.status, t.reference ?? '', t.payment_code ?? '', t.qr_string ?? '',
        t.voucher_code ?? null, t.created_at, t.expires_at, t.paid_at ?? null, t.updated_at, t.ip_masked ?? null, t.country ?? null,
        t.city ?? null, t.region ?? null, t.archived_at ?? null
      );
      counts.transactions++;
    }
    for (const e of batch.events ?? []) {
      // Re-sent batches must not duplicate the import trail.
      if ((ctx.storage.sql as unknown as Sql).exec('SELECT 1 FROM payment_events WHERE transaction_id = ? AND source = ? AND at = ?', e.transaction_id, e.source ?? 'import', e.at).toArray().length) continue;
      (ctx.storage.sql as unknown as Sql).exec(
        'INSERT INTO payment_events (transaction_id, at, source, status_from, status_to, note, raw) VALUES (?, ?, ?, ?, ?, ?, ?)',
        e.transaction_id, e.at, e.source ?? 'import', e.status_from ?? null, e.status_to ?? null, e.note ?? '', e.raw ?? null
      );
      counts.events++;
    }
  });
  auth.audit((ctx.storage.sql as unknown as Sql), adminId, 'import.batch', JSON.stringify(counts));
  await scheduleAlarm(ctx, env);
  return counts;
}


function todayStart() {
  return Date.parse(`${wibString(now()).slice(0, 10)}T00:00:00+07:00`);
}

/** Keeps the callback but drops the signature, which is derived from the API key. */
function redact(fields: Record<string, string>) {
  const { signature: _s, ...rest } = fields;
  return rest;
}

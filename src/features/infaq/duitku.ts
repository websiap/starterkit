import { DEFAULT_BRAND } from './brand';
import { constantTimeEqual, md5, sha256 } from './crypto';
import type { DuitkuConfig } from './config';

/** Callback signature: MD5(merchantCode + amount + merchantOrderId + apiKey). Accepts any of the given keys. */
export async function verifyCallbackSignature(
  f: { merchantCode: string; amount: string; merchantOrderId: string; signature: string },
  merchantCode: string,
  keys: string[]
): Promise<boolean> {
  if (f.merchantCode !== merchantCode || !/^[a-f0-9]{32}$/i.test(f.signature)) return false;
  for (const k of keys) {
    if (constantTimeEqual(await md5(f.merchantCode + f.amount + f.merchantOrderId + k), f.signature.toLowerCase())) return true;
  }
  return false;
}

export interface QrisResult {
  ok: true;
  reference: string;
  qrString: string;
}

export type DuitkuError = { ok: false; error: string; details?: unknown };

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  const text = await res.text();
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function createQris(
  c: DuitkuConfig,
  p: { merchantOrderId: string; amount: number; productDetails: string; callbackUrl: string; expiryMinutes: number }
): Promise<QrisResult | DuitkuError> {
  try {
  const signature = await md5(c.merchantCode + p.merchantOrderId + p.amount + c.apiKey);
  const res = await fetch(`${c.baseUrl}/webapi/api/merchant/v2/inquiry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      merchantCode: c.merchantCode,
      paymentAmount: p.amount,
      merchantOrderId: p.merchantOrderId,
      productDetails: p.productDetails,
      paymentMethod: c.paymentMethod,
      callbackUrl: p.callbackUrl,
      expiryPeriod: p.expiryMinutes,
      signature,
    }),
  });
  const r = await readJson(res);
  if (res.ok && r?.statusCode === '00' && typeof r.qrString === 'string' && r.qrString.length > 0 && typeof r.reference === 'string' && r.reference.length > 0)
    return { ok: true, reference: String(r.reference ?? ''), qrString: r.qrString };
  return { ok: false, error: String(r?.statusMessage ?? r?.Message ?? `Duitku menolak permintaan (${res.status})`), details: r };
  } catch {
    return { ok: false, error: 'Duitku tidak bisa dihubungi. Coba kembali nanti.' };
  }
}

export interface PopResult {
  ok: true;
  reference: string;
}

export async function createPop(
  c: DuitkuConfig,
  p: { merchantOrderId: string; amount: number; productDetails: string; callbackUrl: string; returnUrl: string; expiryMinutes: number; email?: string },
  at = Date.now()
): Promise<PopResult | DuitkuError> {
  try {
  const timestamp = String(at);
  const res = await fetch(`${c.popApiBaseUrl}/api/merchant/createInvoice`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'x-duitku-signature': await sha256(c.merchantCode + timestamp + c.apiKey),
      'x-duitku-timestamp': timestamp,
      'x-duitku-merchantcode': c.merchantCode,
    },
    body: JSON.stringify({
      paymentAmount: p.amount,
      merchantOrderId: p.merchantOrderId,
      productDetails: p.productDetails,
      email: p.email ?? DEFAULT_BRAND.donorEmail,
      callbackUrl: p.callbackUrl,
      returnUrl: p.returnUrl,
      expiryPeriod: p.expiryMinutes,
    }),
  });
  const r = await readJson(res);
  if (res.ok && r?.statusCode === '00' && typeof r.reference === 'string' && r.reference.length > 0) return { ok: true, reference: r.reference };
  return { ok: false, error: String(r?.statusMessage ?? `Duitku POP menolak permintaan (${res.status})`), details: r };
  } catch {
    return { ok: false, error: 'Duitku POP tidak bisa dihubungi. Coba kembali nanti.' };
  }
}

export interface StatusCheck {
  ok: true;
  /** '00' paid, '01' pending/processing, '02' failed or cancelled. */
  statusCode: string;
  statusMessage: string;
  amount: string;
  reference: string;
  raw: Record<string, unknown>;
}

export async function checkTransaction(c: DuitkuConfig, merchantOrderId: string): Promise<StatusCheck | DuitkuError> {
  try {
  const res = await fetch(`${c.baseUrl}/webapi/api/merchant/transactionStatus`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ merchantCode: c.merchantCode, merchantOrderId, signature: await md5(c.merchantCode + merchantOrderId + c.apiKey) }),
  });
  const r = await readJson(res);
  if (res.ok && r && ['00', '01', '02'].includes(String(r.statusCode)))
    return {
      ok: true,
      statusCode: String(r.statusCode),
      statusMessage: String(r.statusMessage ?? ''),
      amount: String(r.amount ?? ''),
      reference: String(r.reference ?? ''),
      raw: r,
    };
  return { ok: false, error: `Duitku tidak bisa dihubungi (${res.status})`, details: r };
  } catch {
    return { ok: false, error: 'Duitku tidak bisa dihubungi. Coba kembali nanti.' };
  }
}

/** Tests credentials by listing payment methods, which needs a valid signature but creates nothing. */
export async function testCredentials(c: Pick<DuitkuConfig, 'merchantCode' | 'apiKey' | 'baseUrl'>, at = new Date()): Promise<{ ok: true } | DuitkuError> {
  const pad = (n: number) => String(n).padStart(2, '0');
  const datetime = `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`;
  const amount = 10000;
  try {
    const res = await fetch(`${c.baseUrl}/webapi/api/merchant/paymentmethod/getpaymentmethod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantcode: c.merchantCode, amount, datetime, signature: await sha256(c.merchantCode + amount + datetime + c.apiKey) }),
    });
    const r = await readJson(res);
    if (res.ok && r?.responseCode === '00') return { ok: true };
    return { ok: false, error: String(r?.responseMessage ?? r?.Message ?? `Ditolak Duitku (${res.status})`), details: r };
  } catch (e) {
    return { ok: false, error: `Duitku tidak bisa dihubungi: ${(e as Error).message}` };
  }
}

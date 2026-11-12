import type { CloudflareAccount, CloudflareZone } from './types';
import { validateDomainZone } from './validate';

// ponytail: satu halaman (50 item) untuk akun dan zone; tambah cursor kalau akun punya lebih dari 50 zone.
const CF_API_BASE = 'https://api.cloudflare.com/client/v4';

export function tokenCreateUrl(): string {
  const permissions = [
    { key: 'workers_scripts', type: 'edit' },
    { key: 'zone', type: 'read' },
    { key: 'workers_routes', type: 'edit' },
  ];
  const params = new URLSearchParams({ permissionGroupKeys: JSON.stringify(permissions), accountId: '*', zoneId: 'all', name: 'infaq-deploy-cli' });
  return `https://dash.cloudflare.com/profile/api-tokens?${params}`;
}

export function sanitizeError(err: unknown, token?: string): string {
  let msg = err instanceof Error ? err.message : String(err);
  msg = msg.replace(/Bearer\s+[A-Za-z0-9_.-]+/gi, 'Bearer [REDACTED]');
  if (token && token.length > 3) msg = msg.split(token).join('[REDACTED_TOKEN]');
  return msg;
}

export async function cfFetch<T = unknown>(endpoint: string, token: string, init?: RequestInit): Promise<T> {
  try {
    const res = await fetch(`${CF_API_BASE}${endpoint}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init?.headers },
    });
    const data = (await res.json().catch(() => null)) as { success?: boolean; errors?: Array<{ message: string }>; result?: T } | null;
    if (!res.ok || !data?.success) {
      throw new Error(data?.errors?.map((e) => e.message).join(', ') || `Cloudflare API error ${res.status}: ${res.statusText}`);
    }
    return data.result as T;
  } catch (err) {
    throw new Error(sanitizeError(err, token));
  }
}

export async function listAccounts(token: string): Promise<CloudflareAccount[]> {
  const result = await cfFetch<Array<{ id: string; name: string }>>('/accounts?per_page=50', token);
  return (result || []).map((a) => ({ id: a.id, name: a.name }));
}

export async function listZones(token: string, accountId?: string): Promise<CloudflareZone[]> {
  const query = accountId ? `?account.id=${encodeURIComponent(accountId)}&status=active&per_page=50` : '?status=active&per_page=50';
  const result = await cfFetch<Array<{ id: string; name: string; status: string; account?: { id: string; name: string } }>>(`/zones${query}`, token);
  return (result || []).map((z) => ({ id: z.id, name: z.name, status: z.status, account: { id: z.account?.id || '', name: z.account?.name || '' } }));
}

/** Pastikan domain berada di zone aktif milik akun ini; pilih zone paling spesifik. */
export async function validateDomainOwnership(token: string, accountId: string, domain: string): Promise<CloudflareZone> {
  const zones = await listZones(token, accountId);
  const matching = zones
    .filter((z) => z.account.id === accountId && validateDomainZone(domain, z.name))
    .sort((a, b) => b.name.length - a.name.length);
  const first = matching[0];
  if (!first) throw new Error(`Domain "${domain}" tidak ada di zone aktif pada akun Cloudflare ${accountId}.`);
  const second = matching[1];
  if (second && second.name.length === first.name.length && second.id !== first.id) {
    throw new Error(`Zone untuk "${domain}" ambigu (${first.name}, ${second.name}).`);
  }
  return first;
}

/** Nama secret yang sudah terpasang di Worker. Worker harus sudah ada (setelah deploy pertama). */
export async function listWorkerSecrets(token: string, accountId: string, worker: string): Promise<string[]> {
  const result = await cfFetch<Array<{ name: string }>>(`/accounts/${accountId}/workers/scripts/${worker}/secrets`, token);
  return (result || []).map((s) => s.name);
}

export async function putWorkerSecret(token: string, accountId: string, worker: string, name: string, value: string): Promise<void> {
  await cfFetch(`/accounts/${accountId}/workers/scripts/${worker}/secrets`, token, {
    method: 'PUT',
    body: JSON.stringify({ name, text: value, type: 'secret_text' }),
  });
}

/** 32 random bytes, hex-encoded for the starter settings encryption contract. */
export function generateSettingsKey(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
}

import fs from 'node:fs';
import path from 'node:path';
import type { SavedAccount, SiteConfig } from './types';
import { stripJsonComments, validateAccountId, validateSiteConfig, validateSiteName } from './validate';

export const getDeployDir = (base = process.cwd()) => path.resolve(base, '.deploy');
export const getSitesDir = (base = process.cwd()) => path.resolve(base, 'sites');

// ---------- Kredensial: .deploy/accounts/<account_id>/token ----------

export function listSavedAccounts(deployDir = getDeployDir()): SavedAccount[] {
  const dir = path.join(deployDir, 'accounts');
  if (!fs.existsSync(dir)) return [];
  const out: SavedAccount[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || validateAccountId(e.name)) continue;
    const file = path.join(dir, e.name, 'token');
    if (!fs.existsSync(file)) continue;
    const token = fs.readFileSync(file, 'utf-8').trim();
    if (token) out.push({ accountId: e.name, token });
  }
  return out;
}

export function readToken(deployDir: string, accountId: string): string | null {
  const invalid = validateAccountId(accountId);
  if (invalid) throw new Error(`Account ID tidak valid: ${invalid}`);
  const file = path.join(deployDir, 'accounts', accountId, 'token');
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, 'utf-8').trim() || null;
}

export function writeToken(deployDir: string, accountId: string, token: string): void {
  const invalid = validateAccountId(accountId);
  if (invalid) throw new Error(`Account ID tidak valid: ${invalid}`);
  const dir = path.join(deployDir, 'accounts', accountId);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'token');
  fs.writeFileSync(file, token.trim(), { encoding: 'utf-8', mode: 0o600 });
  try { fs.chmodSync(file, 0o600); } catch { /* filesystem non-POSIX */ }
}

// ---------- Site: sites/<nama>.jsonc ----------

export function resolveSitePath(siteName: string, sitesDir = getSitesDir()): string {
  const err = validateSiteName(siteName);
  if (err) throw new Error(`Nama site "${siteName}" tidak valid: ${err}`);
  const dir = path.resolve(sitesDir);
  const jsonc = path.join(dir, `${siteName}.jsonc`);
  const target = fs.existsSync(jsonc) ? jsonc : path.join(dir, `${siteName}.json`);
  if (!fs.existsSync(target)) throw new Error(`Site "${siteName}" tidak ditemukan di ${sitesDir}.`);
  return target;
}

export function readSiteConfig(filePath: string): SiteConfig {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripJsonComments(fs.readFileSync(filePath, 'utf-8')));
  } catch (err) {
    throw new Error(`JSON/JSONC di ${filePath} tidak valid: ${err instanceof Error ? err.message : String(err)}`);
  }
  const v = validateSiteConfig(parsed);
  if (typeof v === 'string') throw new Error(`Konfigurasi tidak valid di ${filePath}: ${v}`);
  return v;
}

export function writeSiteConfig(filePath: string, c: SiteConfig): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const body =
    `{\n  // Nama Worker di Cloudflare\n  "worker": ${JSON.stringify(c.worker)},\n` +
    `  // Nama instansi\n  "instansi": ${JSON.stringify(c.instansi)}` +
    (c.domain ? `,\n  // Custom domain\n  "domain": ${JSON.stringify(c.domain)}` : '') +
    (c.account_id ? `,\n  // Cloudflare Account ID\n  "account_id": ${JSON.stringify(c.account_id)}` : '') +
    (c.brand && Object.keys(c.brand).length
      ? `,\n  // Brand awal. Admin bisa mengubahnya di Pengaturan > Brand; logo diunggah dari sana.\n  "brand": {\n` +
        Object.entries(c.brand).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') +
        `\n  }`
      : '') +
    `\n}\n`;
  fs.writeFileSync(filePath, body, { encoding: 'utf-8', flag: 'wx' });
}

export function listSites(sitesDir = getSitesDir()): Array<{ name: string; path: string; config: SiteConfig }> {
  if (!fs.existsSync(sitesDir)) return [];
  const dir = path.resolve(sitesDir);
  const sites: Array<{ name: string; path: string; config: SiteConfig }> = [];
  const workers = new Map<string, string>();
  const domains = new Map<string, string>();

  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || !/\.jsonc?$/.test(e.name)) continue;
    const name = e.name.replace(/\.jsonc?$/, '');
    const nameErr = validateSiteName(name);
    if (nameErr) throw new Error(`Nama file site "${e.name}" tidak valid: ${nameErr}`);
    const full = path.join(dir, e.name);
    const config = readSiteConfig(full);

    const w = workers.get(config.worker);
    if (w) throw new Error(`Nama worker "${config.worker}" dipakai ganda oleh site "${name}" dan "${w}".`);
    workers.set(config.worker, name);
    if (config.domain) {
      const d = domains.get(config.domain);
      if (d) throw new Error(`Domain "${config.domain}" dipakai ganda oleh site "${name}" dan "${d}".`);
      domains.set(config.domain, name);
    }
    sites.push({ name, path: full, config });
  }
  return sites.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Wrangler config per site, derived from the Cloudflare Vite build's Worker config.
 * Asset and main paths stay relative to the built Worker directory.
 */
export function generateWranglerConfig(base: Record<string, unknown>, site: SiteConfig, opts: { accountId?: string | undefined } = {}): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
  copy.name = site.worker;
  if (site.domain) copy.routes = [{ pattern: site.domain, custom_domain: true }];
  else delete copy.routes;
  const accountId = site.account_id || opts.accountId;
  if (accountId) copy.account_id = accountId;
  const vars = { ...((copy.vars as Record<string, unknown>) || {}) };
  delete vars.BRAND;
  if (site.brand && Object.keys(site.brand).length) vars.BRAND = JSON.stringify(site.brand);
  copy.vars = vars;
  return copy;
}

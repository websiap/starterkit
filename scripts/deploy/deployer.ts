import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';
import type { DeployOptions, SiteConfig } from './types';
import { generateWranglerConfig, getDeployDir, getSitesDir, listSites, readSiteConfig, readToken, resolveSitePath, writeToken } from './config';
import { generateSettingsKey, listAccounts, listWorkerSecrets, putWorkerSecret, validateDomainOwnership } from './cloudflare';
import { askMaskedToken } from './wizard';
import { validateAccountId, validateSiteConfig, validateSiteName } from './validate';

export function runBuild(): void {
  console.log('\nMenjalankan "vite build"...');
  const proc = spawnSync('bun', ['run', 'build'], { stdio: 'inherit' });
  if (proc.error) throw new Error(`Gagal menjalankan build: ${proc.error.message}`);
  if (proc.status !== 0) throw new Error(`Build gagal (status ${proc.status}).`);
}

export async function pollLiveUrl(url: string, timeoutMs = 60_000, intervalMs = 3_000): Promise<boolean> {
  console.log(`\nMenunggu ${url} ...`);
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'infaq-deploy-healthcheck/1.0' }, signal: AbortSignal.timeout(5000) });
      if (res.status >= 200 && res.status < 400) {
        console.log(`✔ Merespons HTTP ${res.status} setelah ${Math.round((Date.now() - start) / 1000)} detik.`);
        return true;
      }
    } catch { /* DNS atau sertifikat belum siap */ }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

async function confirm(text: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question(text);
  rl.close();
  return ['y', 'ya', 'yes'].includes(a.trim().toLowerCase());
}

/** Dry-run works without a build, credentials or network. */
const DRY_RUN_BASE = {
  name: 'infaqlink',
  main: 'index.js',
  compatibility_date: '2025-08-03',
  assets: { directory: '../client' },
  durable_objects: { bindings: [{ name: 'DB', class_name: 'InfaqlinkDb' }] },
  migrations: [{ tag: 'v1', new_sqlite_classes: ['InfaqlinkDb'] }],
  secrets: { required: ['AUTH_PEPPER', 'SETTINGS_KEY'] },
  no_bundle: true,
};

/** Never rotate an existing secret; preserve local recovery copies with private permissions. */
export async function ensureSiteSecrets(token: string, accountId: string, worker: string, deployDir: string): Promise<void> {
  const existing = await listWorkerSecrets(token, accountId, worker);
  for (const name of ['AUTH_PEPPER', 'SETTINGS_KEY']) {
    if (existing.includes(name)) continue;
    const keyFile = path.join(deployDir, 'keys', `${worker}.${name.toLowerCase()}`);
    let key = fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf-8').trim() : '';
    if (key && !/^[a-f0-9]{64}$/i.test(key)) throw new Error(`Salinan ${name} tidak valid: ${keyFile}`);
    if (!key) {
      key = generateSettingsKey();
      fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(keyFile, key, { encoding: 'utf-8', mode: 0o600, flag: 'wx' });
    }
    fs.chmodSync(keyFile, 0o600);
    await putWorkerSecret(token, accountId, worker, name, key);
    console.log(`✔ ${name} dipasang; salinan pemulihan: ${keyFile}`);
  }
}

export async function deploySite(siteName: string, siteConfig: SiteConfig, options: DeployOptions = {}): Promise<boolean> {
  const distServerDir = options.distServerDir || path.resolve(process.cwd(), 'dist/infaqlink');
  const deployDir = options.deployDir || getDeployDir();
  const basePath = path.join(distServerDir, 'wrangler.json');

  const nameErr = validateSiteName(siteName);
  if (nameErr) throw new Error(`Nama site tidak valid: ${nameErr}`);
  const config = validateSiteConfig(siteConfig);
  if (typeof config === 'string') throw new Error(`Konfigurasi site "${siteName}" tidak valid: ${config}`);

  if (!options.dryRun && !fs.existsSync(basePath)) throw new Error(`${basePath} tidak ada. Jalankan build dulu.`);
  const base = fs.existsSync(basePath) ? (JSON.parse(fs.readFileSync(basePath, 'utf-8')) as Record<string, unknown>) : DRY_RUN_BASE;

  const accountId = config.account_id || options.accountId;
  const generated = generateWranglerConfig(base, config, { accountId });

  if (options.dryRun) {
    console.log(`\n[DRY-RUN] ${siteName}`);
    console.log(`  Worker  : ${config.worker}`);
    console.log(`  Instansi: ${config.instansi}`);
    console.log(`  Domain  : ${config.domain || '(tanpa domain khusus)'}`);
    console.log(`  Akun    : ${accountId || '(belum ditentukan)'}`);
    console.log(`  Brand   : ${config.brand ? Object.keys(config.brand).length + ' isian (variabel BRAND)' : '(bawaan)'} `);
    console.log(`  Langkah : cek token & domain → deploy → pasang AUTH_PEPPER dan SETTINGS_KEY bila belum ada → cek https://${config.domain || '<workers.dev>'}/login`);
    console.log(JSON.stringify(generated, null, 2));
    return true;
  }

  if (!accountId) throw new Error(`Account ID untuk "${siteName}" belum ada. Isi "account_id" di sites/${siteName}.jsonc.`);
  const accErr = validateAccountId(accountId);
  if (accErr) throw new Error(`Account ID tidak valid: ${accErr}`);

  let token = options.token && (!options.accountId || options.accountId === accountId) ? options.token : readToken(deployDir, accountId);
  if (!token) {
    if (options.yes) throw new Error(`Token untuk akun ${accountId} tidak ditemukan di .deploy/accounts/. Jalankan tanpa --yes.`);
    token = await askMaskedToken(`Tempel API token untuk akun ${accountId}: `);
    if (await confirm('Simpan token ini untuk deploy berikutnya? (y/N): ')) writeToken(deployDir, accountId, token);
    options.token = token;
    options.accountId = accountId;
  }

  console.log(`Memeriksa token dan akun ${accountId}...`);
  if (!(await listAccounts(token)).some((a) => a.id === accountId)) {
    throw new Error(`Token tidak punya akses ke akun ${accountId}.`);
  }
  if (config.domain) {
    console.log(`Memeriksa domain ${config.domain}...`);
    await validateDomainOwnership(token, accountId, config.domain);
  }

  console.log(`\nSiap deploy "${siteName}": worker ${config.worker}, domain ${config.domain || '-'}, akun ${accountId.slice(0, 6)}…${accountId.slice(-4)}`);
  if (!options.yes && !(await confirm('Lanjutkan deploy live ke Cloudflare? (y/N): '))) {
    console.log('Dibatalkan.');
    return false;
  }

  const tempPath = path.join(distServerDir, `wrangler.${siteName}.json`);
  fs.writeFileSync(tempPath, JSON.stringify(generated, null, 2), 'utf-8');
  try {
    const proc = spawnSync('bun', ['x', 'wrangler', 'deploy', '-c', tempPath], {
      env: { ...process.env, CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId },
      stdio: 'inherit',
    });
    if (proc.error) throw new Error(`Gagal menjalankan wrangler: ${proc.error.message}`);
    if (proc.status !== 0) throw new Error(`wrangler deploy gagal (status ${proc.status}).`);
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
  console.log(`\n✔ Worker "${config.worker}" ter-deploy.`);

  await ensureSiteSecrets(token, accountId, config.worker, deployDir);

  if (config.domain) {
    if (!(await pollLiveUrl(`https://${config.domain}/login`))) {
      throw new Error(`Worker ter-deploy tapi ${config.domain} belum merespons; cek DNS/rute sebelum dianggap siap.`);
    }
    console.log(`\n🚀 Siap: https://${config.domain}/login`);
    console.log(`   Admin pertama: https://${config.domain}/setup, lalu isi Duitku di /admin/pengaturan.`);
  }
  return true;
}

export async function executeDeploy(sites: Array<{ name: string; config: SiteConfig }>, options: DeployOptions = {}): Promise<void> {
  if (!sites.length) throw new Error('Tidak ada site untuk dideploy.');
  if (!options.dryRun) runBuild();
  const failed: string[] = [];
  for (const s of sites) {
    console.log(`\n=== ${s.name} ===`);
    try {
      await deploySite(s.name, s.config, options);
    } catch (err) {
      if (sites.length === 1) throw err;
      console.error(`❌ ${s.name}: ${err instanceof Error ? err.message : String(err)}`);
      failed.push(s.name);
    }
  }
  if (failed.length) throw new Error(`Gagal: ${failed.join(', ')}`);
}

export function loadSite(name: string, sitesDir = getSitesDir()) {
  return { name, config: readSiteConfig(resolveSitePath(name, sitesDir)) };
}

export { listSites };

import readline from 'node:readline/promises';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { type BrandSeed, checkBrandSeed } from '../../src/features/infaqlink/brand';
import { listAccounts, listZones, tokenCreateUrl, validateDomainOwnership } from './cloudflare';
import { getDeployDir, getSitesDir, listSavedAccounts, writeSiteConfig, writeToken } from './config';
import type { SiteConfig } from './types';
import { validateDomain, validateInstansi, validateSiteName, validateWorkerName } from './validate';

export async function askMaskedToken(promptText = 'Tempel API token (input disembunyikan): '): Promise<string> {
  if (!process.stdin.isTTY) throw new Error('Token perlu terminal interaktif (TTY).');
  process.stdout.write(promptText);
  const value = await new Promise<string>((resolve, reject) => {
    const chars: string[] = [];
    const wasRaw = process.stdin.isRaw;
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const done = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(!!wasRaw);
      process.stdout.write('\n');
    };
    const onData = (chunk: Buffer) => {
      for (const c of chunk.toString('utf8')) {
        if (c === '\r' || c === '\n') { done(); resolve(chars.join('')); return; }
        if (c === '\u0003' || c === '\u0004') { done(); reject(new Error('Input token dibatalkan.')); return; }
        if (c === '\u007f' || c === '\b') chars.pop();
        else if (c >= ' ') chars.push(c);
      }
    };
    process.stdin.on('data', onData);
  });
  if (value.trim().length < 20) throw new Error('Token terlalu pendek.');
  return value.trim();
}

export async function ask(rl: readline.Interface, text: string, def?: string, validate?: (v: string) => string | null): Promise<string> {
  for (;;) {
    const answer = (await rl.question(def ? `${text} [${def}]: ` : `${text}: `)).trim() || def || '';
    const err = validate?.(answer);
    if (err) { console.log(`❌ ${err}`); continue; }
    return answer;
  }
}

const yes = (s: string) => ['y', 'ya', 'yes'].includes(s.trim().toLowerCase());
const pickNumber = (max: number, min = 1) => (v: string) => {
  const n = parseInt(v, 10);
  return Number.isNaN(n) || n < min || n > max ? `Pilih angka ${min}–${max}.` : null;
};

/**
 * Pilih akun Cloudflare: pakai token tersimpan atau minta token baru.
 * Mengembalikan token yang sudah terverifikasi dan akun terpilih.
 */
export async function resolveAccount(rl: readline.Interface, deployDir: string): Promise<{ rl: readline.Interface; token: string; accountId: string; saved: boolean }> {
  const savedAccounts = listSavedAccounts(deployDir);
  let token: string | undefined;
  let accountId: string | undefined;
  let saved = false;

  if (savedAccounts.length) {
    console.log('Akun tersimpan:');
    savedAccounts.forEach((a, i) => console.log(`  [${i + 1}] ${a.accountId}`));
    console.log('  [N] Token baru');
    const c = await ask(rl, `Pilih akun [1-${savedAccounts.length}/N]`, '1', (v) => (v.toLowerCase() === 'n' ? null : pickNumber(savedAccounts.length)(v)));
    if (c.toLowerCase() !== 'n') {
      const a = savedAccounts[parseInt(c, 10) - 1]!;
      token = a.token; accountId = a.accountId; saved = true;
    }
  }

  if (!token) {
    const url = tokenCreateUrl();
    console.log('\nBuat API token dengan izin Workers Scripts: Edit, Workers Routes: Edit, Zone: Read.');
    console.log(`Tautan (izin sudah terpilih):\n${url}\n`);
    if (yes(await ask(rl, 'Buka di browser? (y/N)', 'n'))) {
      const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
      execFile(cmd, [url], () => { /* headless: URL tetap tampil di atas */ });
    }
    // readline dan prompt token tidak boleh membaca stdin bersamaan.
    rl.close();
    token = await askMaskedToken();
    rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  }

  console.log('Memeriksa token...');
  const accounts = await listAccounts(token);
  if (!accounts.length) throw new Error('Token ini tidak punya akses ke akun Cloudflare mana pun.');

  if (!accountId) {
    if (accounts.length === 1) {
      accountId = accounts[0]!.id;
      console.log(`Akun: ${accounts[0]!.name} (${accountId})`);
    } else {
      accounts.forEach((a, i) => console.log(`  [${i + 1}] ${a.name} (${a.id})`));
      const c = await ask(rl, `Pilih akun [1-${accounts.length}]`, '1', pickNumber(accounts.length));
      accountId = accounts[parseInt(c, 10) - 1]!.id;
    }
  } else if (!accounts.some((a) => a.id === accountId)) {
    throw new Error('Token tersimpan tidak lagi punya akses ke akun itu.');
  }

  if (!saved && yes(await ask(rl, `Simpan token untuk akun ${accountId} agar deploy berikutnya tidak bertanya? (y/N)`, 'n'))) {
    writeToken(deployDir, accountId, token);
    saved = true;
  }
  return { rl, token, accountId, saved };
}

const field = (k: string) => (v: string) => {
  try { checkBrandSeed({ [k]: v }); return null; } catch (e) { return e instanceof Error ? e.message : String(e); }
};

/**
 * Brand awal site baru. Semua teks ditanyakan dengan default yang netral, supaya tidak ada sisa
 * teks dakwah.id yang ikut bocor ke instansi lain. Warna dikosongkan = warna bawaan.
 * Logo tidak diatur di sini: unggah dari Admin > Pengaturan > Brand.
 */
export async function askBrandSeed(rl: readline.Interface, instansi: string, domain?: string): Promise<BrandSeed | undefined> {
  console.log('\nBrand awal untuk gate dan admin. Tanpa ini gate memakai brand dakwah.id sampai diubah di admin.');
  if (!yes(await ask(rl, 'Atur brand awal sekarang? (Y/n)', 'y'))) return undefined;
  const nameMain = await ask(rl, 'Nama di logo', instansi, field('nameMain'));
  const nameAccent = await ask(rl, 'Akhiran nama (warna teks biasa, boleh kosong)', '', field('nameAccent'));
  const tagline = await ask(rl, 'Tagline di bawah nama (boleh kosong)', '', field('tagline'));
  const productName = await ask(rl, 'Nama produk di judul tab', `Infaq ${instansi}`, field('productName'));
  const headline = await ask(rl, 'Judul beranda', 'Mari Bersedekah', field('headline'));
  const cause = await ask(rl, 'Tujuan donasi (kalimat "Dukung …, lanjut ke konten")', 'kebaikan', field('cause'));
  const description = await ask(rl, 'Deskripsi singkat', `Donasi online untuk ${instansi}. Bersedekah dengan mudah melalui QRIS.`, field('description'));
  const homeUrl = await ask(rl, 'Tautan tujuan bawaan setelah gate', domain ? `https://${domain}` : undefined, field('homeUrl'));
  const donorEmail = await ask(rl, 'Email donor yang dikirim ke Duitku', domain ? `donatur@${domain}` : undefined, field('donorEmail'));
  const primary = await ask(rl, 'Warna utama, mis. #8b1d2c (kosong = bawaan)', '', field('primary'));
  const cta = await ask(rl, 'Warna tombol utama (kosong = bawaan)', '', field('cta'));
  return checkBrandSeed({ nameMain, nameAccent, tagline, productName, headline, cause, description, homeUrl, donorEmail, ...(primary ? { primary } : {}), ...(cta ? { cta } : {}) });
}

export async function runNewSiteWizard(opts: { deployDir?: string; sitesDir?: string } = {}): Promise<{ name: string; path: string; config: SiteConfig; token: string }> {
  const deployDir = opts.deployDir || getDeployDir();
  const sitesDir = opts.sitesDir || getSitesDir();
  let rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    console.log('\n=== SITE BARU ===\n');
    const acc = await resolveAccount(rl, deployDir);
    rl = acc.rl;
    const { token, accountId } = acc;

    const name = await ask(rl, 'Identifier site (slug, misal: dakwah-id)', undefined, (v) => {
      const err = validateSiteName(v);
      if (err) return err;
      return fs.existsSync(path.join(sitesDir, `${v}.jsonc`)) || fs.existsSync(path.join(sitesDir, `${v}.json`)) ? `Site "${v}" sudah ada.` : null;
    });
    const instansi = await ask(rl, 'Nama instansi', undefined, validateInstansi);
    const worker = await ask(rl, 'Nama Worker di Cloudflare', `infaq-${name}`, validateWorkerName);

    console.log('\nMengambil daftar domain di akun...');
    let domain: string | undefined;
    const zones = await listZones(token, accountId);
    if (zones.length) {
      zones.forEach((z, i) => console.log(`  [${i + 1}] ${z.name}`));
      console.log('  [0] Ketik manual / tanpa domain');
      const c = parseInt(await ask(rl, `Pilih domain [0-${zones.length}]`, '1', pickNumber(zones.length, 0)), 10);
      const zone = zones[c - 1];
      if (zone) {
        const sub = await ask(rl, `Subdomain di ${zone.name} (@ untuk domain utama)`, 'infaq', (v) => validateDomain(v === '@' ? zone.name : `${v}.${zone.name}`));
        domain = sub === '@' ? zone.name : `${sub}.${zone.name}`;
      }
    }
    while (!domain) {
      const manual = await ask(rl, 'Custom domain (kosongkan jika belum ada)', '', (v) => (v ? validateDomain(v) : null));
      if (!manual) break;
      try {
        await validateDomainOwnership(token, accountId, manual);
        domain = manual;
      } catch (err) {
        console.log(`❌ ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const brand = await askBrandSeed(rl, instansi, domain);
    const config: SiteConfig = { worker, instansi, ...(domain ? { domain } : {}), account_id: accountId, ...(brand ? { brand } : {}) };
    const file = path.join(sitesDir, `${name}.jsonc`);
    writeSiteConfig(file, config);
    console.log(`\n✔ Dibuat: ${file}`);
    return { name, path: file, config, token };
  } finally {
    rl.close();
  }
}


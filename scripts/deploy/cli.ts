#!/usr/bin/env bun
import readline from 'node:readline/promises';
import { sanitizeError } from './cloudflare';
import { executeDeploy, listSites, loadSite } from './deployer';
import { ask, runNewSiteWizard } from './wizard';
import type { DeployOptions } from './types';

const HELP = `
Deploy Infaq (satu Worker per instansi)

  bun run deploy                  Menu interaktif
  bun run deploy <nama>           Deploy satu site
  bun run deploy --all            Deploy semua site di sites/
  bun run deploy --dry-run        Simulasi: tanpa build, token, atau network
  bun run deploy <nama> -y        Tanpa konfirmasi (token harus sudah tersimpan)
`;

async function menu(options: DeployOptions): Promise<void> {
  for (;;) {
    const sites = listSites();
    console.log('\n=== DEPLOY INFAQ ===');
    if (sites.length) sites.forEach((s, i) => console.log(`  [${i + 1}] ${s.name}  ${s.config.instansi}${s.config.domain ? `  (${s.config.domain})` : ''}`));
    else console.log('  (belum ada site)');
    console.log('  [A] Deploy semua   [D] Dry-run satu site   [N] Site baru   [Q] Keluar');

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const c = (await ask(rl, '\nPilih', sites.length ? '1' : 'N')).toLowerCase();
    rl.close();

    if (c === 'q') return;
    if (c === 'n') {
      const created = await runNewSiteWizard();
      const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
      const go = await ask(rl2, `Deploy "${created.name}" sekarang? (y/n)`, 'y');
      rl2.close();
      if (go.toLowerCase().startsWith('y')) await executeDeploy([{ name: created.name, config: created.config }], { ...options, token: created.token, accountId: created.config.account_id });
      continue;
    }
    if (c === 'a') {
      await executeDeploy(sites, options);
      continue;
    }
    const dry = c === 'd';
    let target = sites[parseInt(c, 10) - 1];
    if (dry) {
      const rl3 = readline.createInterface({ input: process.stdin, output: process.stdout });
      const n = await ask(rl3, 'Nomor site', '1');
      rl3.close();
      target = sites[parseInt(n, 10) - 1];
    }
    if (!target) { console.log('❌ Pilihan tidak valid.'); continue; }
    await executeDeploy([target], { ...options, dryRun: dry || options.dryRun });
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) { console.log(HELP); return; }
  const options: DeployOptions = { dryRun: args.includes('--dry-run'), yes: args.includes('-y') || args.includes('--yes') };
  const name = args.find((a) => !a.startsWith('-'));

  if (args.includes('--all')) return executeDeploy(listSites(), options);
  if (name) return executeDeploy([loadSite(name)], options);
  if (!process.stdin.isTTY) { console.log(HELP); return; }
  await menu(options);
}

main().catch((err) => {
  console.error(`\n❌ ${sanitizeError(err)}`);
  process.exit(1);
});

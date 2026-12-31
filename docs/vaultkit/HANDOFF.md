# Handoff: VaultKit (`usecase/vaultkit`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-12-31.

## Where things stand

- Branch `usecase/vaultkit`, worktree `../websiap-starterkit-vaultkit`. Latest release tag: `vaultkit/v0.6.0` (PLAN stage 2); before it `v0.5.0` (stage 1, the web vault).
- **Release `0.6.1` prepared locally (not tagged or pushed):** merges the starter up to `main` `38c03d5139` (including PR #42 `auth.confirmAdminChanges`, PR #38 adding Google-only members, profile password-change rate limit, data table URL race fix, combined-area links, HEAD fallback pages, `publicSettings` opt-out, release-notes tooling).
  - New migrations since `vaultkit/v0.6.0`: `auth_0007_google_waiting` and `mcp_0004_token_names` (runs even though `mcp` is disabled). No new `vaultkit_*` migrations.
  - Added `src/features/vaultkit/upgrade.test.ts` (rewinds to `v0.6.0`, seeds every data table with real encrypted rows, applies migrations, verifies login, refresh, sync, decryption, and isolation of account password changes/resets from the vault).
  - Added `src/project/release-notes.md` with section `## 0.6.1`. `src/project/installer.json` is unchanged and still accurate.
  - No `mcp` or `home` changes apply to VaultKit (both are disabled in `src/project/config.ts`). No R2 bucket is bound in `wrangler.jsonc`, so the backup files note does not show.
- **Not proven:** a password change, KDF change, or key rotation started in an official app (only the CLI was tried, which has none of them; the API was called by a script with real keys). A real Chrome export file (the test file has its columns). Items the Android app made on the deploy, opened on the web (open since stage 1).
- **Next**: tag and release `vaultkit/v0.6.1` once approved, upgrade the deploy (`https://vaultkit.websiap-dev.workers.dev`), and try an import there. Then PLAN stage 3 (two-step login, devices).

## Good to know

- Upgrading from `v0.5.0` or older: the first unlock, login, or write after `v0.6.0` deletes for good what has been in the trash for 30 days (restore what is still needed before upgrading), and a web page open before `v0.6.0` cannot save until the vault is opened again (it sends no stamp).
- Changing or resetting a starter account password never touches the vault or its master password; deactivating an account blocks both `/app` and Bitwarden API immediately; deleting an account cascades and removes its vault.
- Dev: `bun run dev -- --port 5188 --strictPort`. Local admin: `admin@vaultkit.test` / `Password123!@#` (its vault's master password, local only: `kopi pagi di teras belakang`). The local vault holds test items, three of them forged on purpose: an unreadable one, a passport (type 8), and an SSH key.
- Try destructive things (password change, purge, big imports) in a separate copy with its own data: `git worktree add --detach <folder>`, `bun install`, `bun scripts/setup-dev-vars.mjs`, `bunx vite build`, `bunx vite preview --port 5190`.
- Clients refuse `http://`, so put the HTTPS proxy in front: make a cert (command at the top of `src/features/vaultkit/scripts/https-proxy.mjs`), then `bun src/features/vaultkit/scripts/https-proxy.mjs <port>`.
- CLI: `npm i @bitwarden/cli` in a scratch folder. Always set `BITWARDENCLI_APPDATA_DIR=<folder>/data` and `NODE_EXTRA_CA_CERTS=<cert>`, then `bw config server https://localhost:9443`. `bw import` wants UUIDs as ids in a JSON file, and `bitwardenpasswordprotected` asks for the file's password on a terminal only. The CLI's bundle (`build/bw.js`) is the best reference for file formats.
- The page policy (CSP) is only in the built app: `bun run dev` does not show what it blocks. Check a new outside resource with `bun run preview` (not next to `dev`).
- This machine (WSL) crashed when the suite ran as four parallel processes: run tests with `--maxWorkers=2` (or sequential shards `bunx vitest run --shard=1/6 --maxWorkers=2`, ...), and nothing heavy beside it.
- A vault is turned on from `/app` by a signed-in starter account (`POST /api/vaultkit/setup`); Bitwarden's "Create account" answers 403.
- The deploy: migration `vaultkit_0003_accounts` gives its only admin the vault's email, so after an upgrade from v0.2.1 the user signs in to `/login` with that email and their account password.
- `bun run dev` answers `OPTIONS` itself (Vite CORS), so preflight bugs only show in tests, `preview`, or a deploy.
- NodeWarden (`shuaiplus/NodeWarden`, LGPL) for protocol shapes: clone it to a scratch folder; reference only.

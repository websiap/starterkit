# Handoff: VaultKit (`usecase/vaultkit`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-12-30.

## Where things stand

- Branch `usecase/vaultkit`, worktree `../websiap-starterkit-vaultkit`. Release `vaultkit/v0.6.0` (PLAN stage 2); before it `v0.5.0` (stage 1, the web vault).
- **PLAN stage 2 is done and in v0.6.0:** page protection as response headers, import (`/app/import`), export
  (`/app/export`), change of the master password (`/app/security`), and the rest of the stage 2 Bitwarden API (bulk, partial, purge, trash
  cleanup, password, KDF, stamp, key rotation). It needs migration `vaultkit_0004_trash` (one index).
- Proven: `bun run check`, `init-project --check`, the full suite; browser at 360 px and 1280 px (dev server) and on a production build
  (headers, blocked framing, import of 3,000 items); `bw` CLI 2026.11.2 both ways, also after a new password (web and API) and a key rotation.
- After v0.6.0, not released: the starter up to its pull request #42 is merged. Making an admin, or setting an admin's password, on the
  users page now asks for the acting admin's own password (setting `auth.confirmAdminChanges`, on). Only `src/project/testing.ts` needed a
  change; the vault plugin never creates or changes an admin account. The merge and this fix are committed locally, not pushed.
- **Not proven:** a password change, KDF change, or key rotation started in an official app (only the CLI was tried, which has none of
  them; the API was called by a script with real keys). A real Chrome export file (the test file has its columns). Items the Android app made on
  the deploy, opened on the web (open since stage 1).
- **Next**: the user upgrades the deploy to v0.6.0
  (`https://vaultkit.websiap-dev.workers.dev`), and tries an import there. Then PLAN stage 3 (two-step login, devices).

## Good to know

- The first unlock, login, or write after the upgrade to v0.6.0 deletes for good what has been in the trash for 30 days: restore what is still needed
  before upgrading.
- After the upgrade a web page that was open before it cannot save until the vault is opened again (it sends no stamp); it says so.
- Dev: `bun run dev -- --port 5188 --strictPort`. Local admin: `admin@vaultkit.test` / `Password123!@#` (its vault's master
  password, local only: `kopi pagi di teras belakang`). The local vault holds test items, three of them forged on purpose:
  an unreadable one, a passport (type 8), and an SSH key.
- Try destructive things (password change, purge, big imports) in a separate copy with its own data: `git worktree add --detach <folder>`,
  `bun install`, `bun scripts/setup-dev-vars.mjs`, `bunx vite build`, `bunx vite preview --port 5190`.
- Clients refuse `http://`, so put the HTTPS proxy in front: make a cert (command at the top of
  `src/features/vaultkit/scripts/https-proxy.mjs`), then `bun src/features/vaultkit/scripts/https-proxy.mjs <port>`.
- CLI: `npm i @bitwarden/cli` in a scratch folder. Always set `BITWARDENCLI_APPDATA_DIR=<folder>/data` and
  `NODE_EXTRA_CA_CERTS=<cert>`, then `bw config server https://localhost:9443`. `bw import` wants UUIDs as ids in a JSON file, and
  `bitwardenpasswordprotected` asks for the file's password on a terminal only. The CLI's bundle (`build/bw.js`) is the best reference for file formats.
- The page policy (CSP) is only in the built app: `bun run dev` does not show what it blocks. Check a new outside resource
  with `bun run preview` (not next to `dev`).
- This machine (WSL) crashed when the suite ran as four parallel processes: run it as shards one after the other
  (`bunx vitest run --shard=1/6 --maxWorkers=2`, ...), and nothing heavy beside it.
- A vault is turned on from `/app` by a signed-in starter account (`POST /api/vaultkit/setup`); Bitwarden's "Create account"
  answers 403.
- The deploy: migration `vaultkit_0003_accounts` gives its only admin the vault's email, so after an upgrade from v0.2.1 the
  user signs in to `/login` with that email and their account password.
- `bun run dev` answers `OPTIONS` itself (Vite CORS), so preflight bugs only show in tests, `preview`, or a deploy.
- NodeWarden (`shuaiplus/NodeWarden`, LGPL) for protocol shapes: clone it to a scratch folder; reference only.

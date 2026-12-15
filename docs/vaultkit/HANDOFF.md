# Handoff: VaultKit (`usecase/vaultkit`)

Read with `AGENTS.md`, `AGENTS.project.md`, [SPEC.md](./SPEC.md), [PLAN.md](./PLAN.md). Updated 2026-12-15.

## Where things stand

- Branch `usecase/vaultkit`, worktree `../websiap-starterkit-vaultkit`. Releases: `vaultkit/v0.1.0` (spike),
  `v0.2.0` (server URL at the root), `v0.2.1` (other clients' cipher shapes), `v0.3.0` (CORS headers, PR #23), `v0.4.0` (PLAN step 3:
  accounts tied to the starter).
  The user's deploy `https://vaultkit.websiap-dev.workers.dev` runs v0.2.1 or later: Firefox extension and Android
  log in, sync, and create items (SPEC "Compatibility").
- `main` changes made for VaultKit: `serverApi.rootPaths` (PRs #21, #22), `serverApi.cors.allowHeaders` (PR #23),
  `authScreens` (PR #24).
- PLAN step 3 (accounts tied to the starter) is done, steps 3.1–3.6, released as v0.4.0:
  sign-in by email, `notes` and `mcp` disabled, vault turned on from `/app/vault`, registration from clients closed,
  disabled accounts refused at once. Checked locally: the page turns a vault on, and the official `bw` CLI logs in
  to it at the root URL and creates and reads an item.
- Single-owner UI done (SPEC "Management API and pages"): areas combined, `home` disabled,
  `/` → `/app`, the vault page moved from `/app/vault` to `/app` with an onboarding checklist, users page out of the
  sidebar. `/setup` and the login's forgotten-password line use the project's own text (`authScreens` in
  `src/project/config.ts`, added on `main` in PR #24).
- `bun run check` and `bun run test` pass.
- **Next**: the user upgrades the deploy and signs in to
  `/login` with the vault's email and their account password, then tries Chrome. Then PLAN step 4.

## Good to know

- Dev: `bun run dev -- --port 5188 --strictPort`. Local admin: `admin@vaultkit.test` / `Password123!@#` (its vault's master password,
  local only: `kopi pagi di teras belakang`). Clients refuse `http://`, so put the HTTPS proxy in front:
  make a cert (command at the top of `src/features/vaultkit/scripts/https-proxy.mjs`), then
  `bun src/features/vaultkit/scripts/https-proxy.mjs`.
- CLI: `npm i @bitwarden/cli` in a scratch folder (used `/tmp/vk-bw`), then run it with
  `BITWARDENCLI_APPDATA_DIR=/tmp/vk-bw/data NODE_EXTRA_CA_CERTS=/tmp/vk-cert.pem`,
  `bw config server https://localhost:9443` (or `.../api/bw`). `/tmp` is wiped on reboot: reinstall the CLI and remake the cert
  if they are gone.
- Since step 3.2 a vault is turned on from `/app/vault` by a signed-in starter account (`POST /api/vaultkit/setup`);
  Bitwarden's "Create account" answers 403. Accounts sign in by email (`login: 'email'`).
- Local data: admin `admin@vaultkit.test` with a vault (above). The spike's vault `spike@vaultkit.test` belongs to no
  account and cannot log in; ignore it.
- The deploy at `vaultkit.websiap-dev.workers.dev`: migration `vaultkit_0003_accounts` gives its only admin the vault's
  email, so after the upgrade the user signs in to `/login` with that email and their account password.
- `bun run dev` answers `OPTIONS` itself (Vite CORS), so preflight bugs only show in tests, `preview`, or a deploy.
- NodeWarden source for protocol shapes: `~/.opensrc/repos/github.com/shuaiplus/NodeWarden/main`.

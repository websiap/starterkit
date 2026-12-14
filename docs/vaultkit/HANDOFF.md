# VaultKit handoff

## Where it stands

- Branch `usecase/vaultkit` (worktree `../websiap-starterkit-vaultkit`), **local only, not pushed**.
- Spike done: the official `bw` CLI registers (via script), logs in, syncs, and edits items against the plugin.
  Results and blockers: `docs/vaultkit/SPIKE.md`.
- `bun run check` and `bun run test` pass (one expected failure: extension preflight, blocked on `main`).

## Next

1. Confirm the sub-path server URL on real clients: deploy (or tunnel) and try the Chrome extension, desktop, and
   Android/iOS. Go/no-go for the project.
2. On `main`: `serverApi.cors` extra headers; per-route JSON body limit. Then `bun run sync-main` and drop `.fails`.
3. Decide how vault accounts relate to starter accounts (proposal: 1:1 link, invites from `/admin`, `userDeleted`
   removes the vault).
4. Then phases from the review: devices + notifications hub (WebSocket), attachments/Send (R2), 2FA, backups.

## Good to know

- Dev: `bun run dev -- --port 5188 --strictPort`; HTTPS proxy `bun src/features/vaultkit/scripts/https-proxy.mjs`
  (make the cert first, see the file). CLI: `BITWARDENCLI_APPDATA_DIR=/tmp/vk-bw/data NODE_EXTRA_CA_CERTS=/tmp/vk-cert.pem`.
- Test account (local): register with `bun src/features/vaultkit/scripts/register.ts http://localhost:5188/api/bw <email> <password>`.
  Only the first vault account can register.
- No starter admin was created in local data yet (`/setup`).

# Spike: official Bitwarden client against the starter (2026-12-14)

Question: can official Bitwarden clients use a vault served by a starter plugin, given that the starter owns `/api/*`?

## Result: yes for the CLI, through a server URL with a path

`@bitwarden/cli` 2026.11.2 with server `https://localhost:9443/api/bw` (HTTPS proxy in front of `bun run dev`):

| Step | Result |
|---|---|
| `bw config server …/api/bw` | ✅ client calls `/api/bw/api/*` and `/api/bw/identity/*` |
| `bw login` (prelogin → token → sync → key-id backfill) | ✅ |
| create folder, create login item, edit, trash | ✅ |
| fresh client (new data dir) logs in and decrypts the edited password | ✅ |
| wrong password | ✅ `invalid_grant` |
| database holds only EncStrings | ✅ checked with sqlite3 |

Calls the CLI made: `GET api/config`, `POST identity/accounts/prelogin/password`, `POST identity/connect/token`,
`GET api/sync`, `GET api/accounts/revision-date`, `POST api/accounts/key-management/user-key-id`, plus the cipher and
folder routes.

## Blockers and findings

1. **Browser-extension preflight fails** (`vaultkit.test.ts`, `it.fails`): `src/server/cors.ts` allows only
   `Content-Type, Authorization, X-Private-Api-Key`; extensions send `Bitwarden-Client-Name`, `Device-Type`, … →
   change on `main`: let `serverApi.cors` list extra headers (default unchanged). Note: `bun run dev` hides this,
   because Vite answers `OPTIONS` itself; only the Worker (tests, preview, production) shows it.
2. **JSON body limit 512 KB** on `/api/*` would hit import and key rotation. Not a blocker: a route file that exports
   `upload = { maxSize }` gets the larger limit, and under `serverApi` the starter does not check the Content-Type, so
   JSON passes (`src/index.tsx`). Found in review after the spike.
3. **Clients refuse http://** (CLI hard-codes it). Local testing needs the HTTPS proxy; mobile needs a tunnel or a
   deploy.
4. Not yet tried: browser extension, desktop, Android/iOS with a server URL that has a path. Vaultwarden supports
   sub-path deployments, so it is expected to work; must be confirmed on a deploy before going further.

## What the spike built (`src/features/vaultkit`)

Register (first account only), prelogin, token (password + refresh), sync, profile, revision date, user key id,
ciphers (create, get, replace, trash, delete), folders, known-device stub. No devices, 2FA, notifications,
attachments, sends, invites, rate limits, or link to starter accounts yet.

# 0002: A web installer deploys usecases to the user's own Cloudflare account

Date: 2026-11-17. Status: accepted; not implemented. Step 1 (OAuth spike) done: OAuth works with the "Workers Admin" scope (see Spike findings).

## Context

Each `usecase/*` branch is a single-owner app: one Worker, one `Db` Durable Object (exported under the project's own class name), sometimes an R2 bucket or a second Durable Object, and secrets listed in `.dev.vars.example` (`AUTH_PEPPER`, `SETTINGS_KEY`, sometimes more, e.g. `DATA_KEY` on `qris-bridge`). Today an app is installed with `bun run deploy` from a checkout, which needs Bun, Git, Wrangler and a terminal.

We want people without those tools to install a usecase from a web page, into their own Cloudflare account, and upgrade it later. `websiap-cli` (websiap-cms) is the reference for the deploy steps (merge config, upload, version guard), but it runs locally and keeps tokens in `.env` files.

Facts that shaped the design:

- `api.cloudflare.com` sends no CORS headers (`OPTIONS` answers `400 Method OPTIONS not available`). A browser cannot call the Cloudflare API directly; every call goes through a server.
- Cloudflare offers self-managed OAuth clients (Authorization Code + PKCE, account selection on the consent screen, user-revocable). Public clients need a verified domain, and making a client public is permanent.
- The starter's first visit shows the first-admin setup screen while the database has no users.
- The repository is private. (No longer: it is public since 2026-12-01; see Update 2026-12-01.)
- The installer must run on the Workers free plan (about 10 ms CPU and a small subrequest budget per request).

## Decision

**Who and where**

1. Self-serve: anyone can install a usecase into their own Cloudflare account.
2. The installer is a project built on this starter (`usecase/installer`), hosted on Workers, on the free plan.
3. It is stateless: no user database. Installations are read from the user's account (scripts the installer tagged). Login is "connect Cloudflare".
4. v1 covers install and upgrade. Automatic backup, rollback, uninstall and custom domains are v2.

**Credentials**

5. Primary: OAuth ("Hubungkan Cloudflare"), PKCE, minimal scopes. Fallback: a user-made API token through a prefilled link with minimal permissions, single account, with an expiry. Never a token that can create tokens, never the Global API Key.
6. Credentials (refresh token or API token) are kept only in the user's browser (IndexedDB, encrypted with a non-extractable WebCrypto key). The installer never stores them.
7. The server is a thin relay, `POST /api/relay`: exactly one Cloudflare API call per request, body streamed, method and path checked against an allowlist, same-Origin only, rate-limited per IP, nothing logged. The token passes through; it is never written anywhere.
8. The browser runs the deploy: it downloads the release zip (same origin), unpacks it, hashes assets, builds the multipart upload, and calls the relay step by step. No WebContainer: a small, tested TypeScript module replaces Wrangler.

**App secrets and first admin**

9. Secrets are generated in the browser from `.dev.vars.example` directives (`@generate` generated, `@prompt` asked in a form, `@min` validated), sent once as `secret_text` bindings, and never stored by the installer. The user must download a recovery kit (all values) before installing. Upgrades keep existing secrets (`keep_bindings`).
10. `main` gets an optional `SETUP_CODE` secret: when set, creating the first admin requires it. Unset, behaviour is unchanged. The installer generates it and opens the app with it.

**Releases**

11. A tag `<usecase>/v<semver>` on a `usecase/*` branch runs `.github/workflows/release.yml` (lives on `main`, reaches branches through `sync-main`). It verifies the tag is on `usecase/<usecase>`, runs `bun run check` and `bun run test`, builds, smoke-tests `GET /api/version` on `vite preview`, compares its upload metadata with `wrangler deploy --dry-run --outdir` (added with the installer's deploy module, step 3), fails when the compressed bundle exceeds the free-plan script size, and uploads `zip`, `sha256` and `release.json` to the installer's R2 bucket (no GitHub token in the installer).
12. The zip holds the `vite build` output (with its generated `wrangler.json`), `.dev.vars.example`, and `release.json`: usecase, version, commit, migration names, required secrets, logical R2 bucket names, bundle size, an Indonesian title and description, and the shape of each Vectorize index the Worker binds (dimensions, metric, metadata indexes; `wrangler.json` cannot hold them), and `notes`: the release notes of this version as plain text (never HTML or rendered Markdown), from the project's `src/project/release-notes.md`, or `null` for a project without `installer.json`; a release of an app of the catalog stops without them (older packages may have `null` or no such field). A usecase appears in the catalog only when `release.json` has a title, taken from the project's `src/project/installer.json` (opt-in).
13. The user's account holds the bundled JavaScript, so the user can read it. Accepted.

**Install and upgrade**

14. The user picks the Worker name (default: the usecase name); it is locked after install. R2 buckets are named `<worker-name>-files`, so one account can hold the same usecase twice.
15. Steps, each safe to repeat; on failure the user retries from the start:
    1. verify the token and its scopes;
    2. create missing R2 buckets;
    3. upload assets (upload session, only missing hashes);
    4. upload the script in one multipart call: code, bindings, Durable Object migrations, secrets;
    5. enable `workers.dev`, creating the account subdomain if it has none;
    6. poll `GET /api/version` until the new version is live.
16. `main` gets `GET /api/version`: public, `Cache-Control: no-store`, returning `usecase`, `version`, `commit` (injected at build; `0.0.0-dev` in dev) and the build's migration names (the database has applied them, or applies them at its next start).
17. Upgrade refuses a build that does not contain every migration of the live build (a downgrade or another branch; the Worker would refuse to start). When the build adds migrations, the installer lists them, links to Admin > Backup, and requires a "backed up" checkbox.

## Order of work

1. OAuth spike with a private client: scope names (Workers script upload and secrets, R2, workers.dev subdomain), token lifetimes and refresh, CORS on the token endpoint, free-plan limits. The result decides OAuth or manual token as the primary path.
2. `main`: `/api/version`, `SETUP_CODE`, version injection, `release.yml`; `check-branches`, `sync-main`, a trial release `resto/v1.0.0`.
3. `usecase/installer`: install.
4. Upgrade: migration guard and backup warning. Built (`inspectInstalled` and `install` in `deploy/install.ts`):
   - A Worker that has the chosen name is an upgrade when its `/api/version` answers the same usecase with a lower version than the release, and the release holds every migration it has applied. Anything else is refused with the reason (another usecase, the same or a newer version, a missing migration, an app that does not answer). Nothing is uploaded before that.
   - The upload sends `keep_bindings: ['secret_text']` and only the secrets the Worker lacks (read from its settings), so an existing secret is never replaced: not `DATA_KEY`, not `SETUP_CODE`. `install` drops any other secret the plan carries.
   - New migrations need the "backed up" box (`plan.backedUp`, checked by `install` and not only by the page). The Durable Object migration steps come from the script's current tag, as for a first install.
   - The workers.dev address is left as the owner has it, and the recovery kit is offered only for new secrets.

## Spike findings

2026-11-17, with a private self-managed OAuth client and a local harness (PKCE in the browser, Cloudflare API calls through a local relay):

- **Token endpoint allows CORS** (with the client's "Allowed CORS Origins"): the PKCE code exchange works from the browser, no client secret.
- **Access tokens last 1 hour. No refresh token is issued**, and `offline_access` cannot be selected for a self-managed client. The user reconnects per session; once consent is given, reconnecting is a redirect.
- **Scopes.** The dashboard groups Workers permissions into one row (Admin / Edit / Content Read / Metadata Read). `workers-scripts.write` exists in `GET /oauth/scopes` but a self-managed client may not request it (`invalid_scope`). `workers-scripts.edit` ("Workers Editor") can list scripts but **cannot upload** (403 on `PUT /workers/scripts/:name` and on the beta `POST /workers/workers`). **`workers-scripts.admin` ("Workers Admin") works** for every install step.
- Working scope set: `user-details.read`, `account-settings.read`, `workers-scripts.admin`, `workers-r2.write`.
- With that set, all succeeded: list accounts, read the workers.dev subdomain, create and delete an R2 bucket, upload a module Worker with a `secret_text` binding, an R2 binding, a SQLite Durable Object migration and `tags`, enable workers.dev, call it (the Durable Object, secret and bucket were live), read the tags back from `/settings`, delete everything. The beta Workers API (`/workers/workers` + `versions?deploy=true`) also works.
- `GET /user/tokens/verify` rejects OAuth tokens (401); validate with `GET /accounts` instead.
- `workers-platform.read/write`, the example in Cloudflare's docs, does not exist.
- Not yet tested: the static assets upload session, creating a workers.dev subdomain on an account without one, `keep_bindings` on an upgrade, free-plan limits on the relay. The upgrade is tested against an in-memory account that behaves as Cloudflare documents (`deploy.test.ts`); that `keep_bindings` keeps secrets on the real API is still to be confirmed with one upgrade of a throwaway app. These are covered while building step 3.

Consequence for decision 5: OAuth requests "Workers Admin", broader than needed on paper. Scripts write alone can already overwrite or delete every Worker in the account, so the extra risk is small; the installer page explains why the permission is needed and how to revoke it. The manual API token (with exactly "Workers Scripts: Edit" and "Workers R2 Storage: Edit") stays as the narrow alternative. Decision 6 simplifies: there is no refresh token, so the access token is kept only for the tab: in `sessionStorage` (with the chosen account), which survives a refresh, goes when the tab closes, and is not resumed within a minute of its expiry. Nothing else is persisted in the browser and the installer's server never sees it. A manual API token is kept the same way, for the tab only (not in IndexedDB as decision 6 first said).

## Update 2026-12-01: the repository is public

The repository moved from `fadlee/fullstack-hono-react-cf` (private) to `websiap/starterkit` (public), with every branch and tag. `main` and every `usecase/*` branch, and their history, are now readable by anyone.

- **Decisions unchanged.** No decision relied on the code being secret: credentials stay in the user's browser (6), app secrets are generated per install and never committed (9), and `.dev.vars` is not in the repository. Decision 13 already accepted that the user can read the bundled code; now anyone can read the source.
- **Releases stay in R2.** The installer downloads the zip from its own origin (decision 8) and keeps working when GitHub is slow, down or rate-limiting (60 unauthenticated API requests per hour per IP). Fetching GitHub Release assets from the browser would also need checking for CORS. Nothing to change in `release.yml` or the installer. The release workflow now runs in `websiap/starterkit`, which needs its own `INSTALLER_RELEASES_BUCKET` variable and `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets.
- **Branches now reach projects automatically.** `release.yml` and the other starter files still reach every project branch from `main`, now also by the workflow that merges `main` into each project branch that passes (`.github/workflows/check-branches.yml`), not only by `sync-main`.
- **To keep in mind.** A secret committed by mistake is public at once and stays in history: rotate it, do not only delete the file. Project-specific data (client names, real addresses) does not belong in the repository.

## Alternatives considered

- **Operator-only installer (deploy for clients from our own tool).** Lower risk, but not self-serve.
- **Local web UI (`bunx installer`).** Keeps tokens on the machine and could reuse Wrangler, but needs Bun and a terminal, which is what we want to remove.
- **Tokens encrypted in the installer's database** (server key, or a key from a user passphrase or passkey). A database leak or a compromised server would expose every account; the browser-only store needs no recovery story because tokens can be re-created.
- **The server runs the whole deploy in one request.** Simpler, equally safe, but exceeds free-plan CPU and subrequest limits.
- **WebContainer running Wrangler in the browser.** CORS still applies, so a relay is still needed; adds a commercial license, tens of MB per session, COOP/COEP headers, and fragility on every Wrangler upgrade.
- **GitHub Releases as the artifact store.** The repository is private, so the installer would need a GitHub token. (The repository is now public, so this reason is gone; R2 stays for the reasons in Update 2026-12-01.)
- **Version stored as a script tag read through the Cloudflare API.** No `main` change, but lost on a manual `wrangler deploy`, and it cannot report applied migrations.

## Consequences

- No background upgrades: an upgrade happens when the user opens the installer.
- A leak of the installer's storage exposes no user credentials; a compromised installer could still steal tokens while in use (it serves the page). Short-lived OAuth tokens, minimal scopes and user revocation limit the damage.
- Losing the recovery kit and the account means passwords and encrypted settings cannot be recovered on a move to another account. Upgrades in place never need it.
- `main` gains `/api/version`, `SETUP_CODE` and `release.yml`; every project gets them through `sync-main`.

# Deploying the installer

The installer (`usecase/installer`) runs on the Workers free plan. Use one Cloudflare account for the Worker, its
`installer-releases` bucket, and the release workflow's uploads. OAuth needs the installer's address, so the first
deploy offers only the API token and OAuth is added afterwards.

## 1. First deploy (API token only)

```sh
bunx wrangler login
bun run deploy
```

`bun run deploy` creates the `installer-releases` bucket if it is missing, sets `AUTH_PEPPER` and `SETTINGS_KEY`,
builds, and runs `wrangler deploy`. `CF_OAUTH_CLIENT_ID` is empty in `wrangler.jsonc`, so the page offers only a
user-made API token.

Then lock the first-admin screen, so nobody else becomes the installer's admin:

```sh
openssl rand -hex 16 | bunx wrangler secret put SETUP_CODE
```

Keep the value. Create the admin at `https://installer.<subdomain>.workers.dev/setup#setup=<code>`. Accounts on the
installer only serve the operator (settings, backups); installing apps needs none.

## 2. Fill the catalog

`.github/workflows/release.yml` uploads each release to the bucket when the repository has, under
Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `INSTALLER_RELEASES_BUCKET` | `installer-releases` |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | the installer's account |
| Secret | `CLOUDFLARE_API_TOKEN` | a token with Workers R2 Storage edit on that account |

A tag `<usecase>/v<MAJOR.MINOR.PATCH>` on a commit of `usecase/<usecase>` then builds, tests, and uploads
`<usecase>/<version>/<usecase>-<version>.{zip,zip.sha256,json}`. A usecase is listed only when its branch has
`src/project/installer.json` (`title`, `description`).

A release built before these settings (its files are a workflow artifact) is uploaded by hand, each of the three files:

```sh
bunx wrangler r2 object put installer-releases/qris-bridge/0.1.1/qris-bridge-0.1.1.zip --file qris-bridge-0.1.1.zip --remote
```

Check: `GET /api/releases` on the installer lists it.

## 3. OAuth client

Create a self-managed OAuth client in the Cloudflare dashboard:

- Redirect URI: `https://<installer host>/oauth/callback`
- Allowed CORS origins: `https://<installer host>` (the page exchanges the code itself, with PKCE and no secret)
- Scopes: `user-details.read`, `account-settings.read`, `workers-scripts.admin`, `workers-r2.write`

"Workers Admin" is the narrowest scope that can upload a script (see the spike findings in
`docs/decisions/0002-web-installer.md`). Cloudflare issues no refresh token to such a client: access lasts an hour.

## 4. Second deploy

Set the client ID (public, not a secret) in `wrangler.jsonc`:

```jsonc
"vars": { "CF_OAUTH_CLIENT_ID": "<client id>" },
```

and run `bun run deploy` again. The page now shows "Hubungkan Cloudflare".

## A private client, then a public one

A private client is enough to test with your own account. For other people to connect, the client must be public,
which needs a verified domain, so the installer moves to a custom domain first (and the redirect URI and CORS origin
follow it). Making a client public cannot be undone. Test everything with a private client or an API token before.

## Updating

`bun run sync-main` for starter updates, then `bun run deploy`. The installer keeps no data, so a deploy never needs a
backup first.

## Upgrading an installed app

Cut a new release of the usecase (`git tag <usecase>/v<next> origin/usecase/<usecase> && git push origin <usecase>/v<next>`),
then open the installer, connect, pick the usecase, and type the name of the installed Worker. The page shows
"akan diperbarui dari versi X ke Y"; secrets, accounts, and data stay. When the new version adds database migrations the
owner backs up first (Admin > Backup of that app) and ticks the box.

An app has to answer `GET /api/version` to be upgraded this way. One installed before that endpoint existed (a release
before `main` had it) is updated once with `bun run deploy` from its branch; the installer can upgrade it from then on.
An installer in the same account as the app needs `global_fetch_strictly_public` (set in `wrangler.jsonc`), or its
probe is refused with error 1042.

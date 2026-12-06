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

Keep the value. Create the admin at `https://installer.<subdomain>.workers.dev/setup#setup=<code>`.

Installing needs an account. Open signup for members in `/admin/settings` → Akun & Login → Pendaftaran publik (it is
off by default). Members land on `/app` (Aplikasi saya); admins manage releases in `/admin`.

## 2. Fill the catalog

`.github/workflows/release.yml` uploads each release to the bucket when the repository has, under
Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `INSTALLER_RELEASES_BUCKET` | `installer-releases` |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | the installer's account |
| Secret | `CLOUDFLARE_API_TOKEN` | a token with Workers R2 Storage edit on that account |

A tag `<usecase>/v<MAJOR.MINOR.PATCH>` on a commit of `usecase/<usecase>` then builds, tests, and uploads
`<usecase>/<version>/<usecase>-<version>.{zip,zip.sha256,json}`. The branch's `src/project/installer.json`
(`title`, `description`) gives the release its default title and description.

An uploaded release is not shown to members yet. In `/admin/rilis`, open the usecase ("Baru, belum diterbitkan"),
pick the offered version, turn on Tampilkan ke pengguna, and save. Title, description, icon, screenshot, order,
featured, and release notes are optional.

A release built before these settings (its files are a workflow artifact) is uploaded by hand, each of the three files:

```sh
bunx wrangler r2 object put installer-releases/qris-bridge/0.1.1/qris-bridge-0.1.1.zip --file qris-bridge-0.1.1.zip --remote
```

Check: `/admin/rilis` lists it; once published, `GET /api/releases` and the landing page do.

## 3. OAuth client

Create a self-managed OAuth client in the Cloudflare dashboard:

- Redirect URI: `https://<installer host>/oauth/callback`
- Allowed CORS origins: `https://<installer host>` (the page exchanges the code itself, with PKCE and no secret)
- Scopes: `user-details.read`, `account-settings.read`, `workers-scripts.admin`, `workers-r2.write`,
  `workers-kv-storage.write` (the recovery kit, kept in the user's Workers KV), `vectorize.write` (apps with a
  Vectorize index; a Workers AI binding needs no scope), `account-analytics.read` (resource usage on `/app/akun`)

The page asks for exactly these scopes (`SCOPES` in `deploy/oauth.ts`); one the client does not allow fails every
sign-in with `invalid_scope`, so allow a new scope on the client before deploying a page that asks for it.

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

`bun run sync-main` for starter updates, then `bun run deploy`. The installer keeps accounts, installation records,
and release settings: back up in `/admin/backup` before a deploy that adds migrations.

## Upgrading an installed app

Cut a new release of the usecase (`git tag <usecase>/v<next> origin/usecase/<usecase> && git push origin <usecase>/v<next>`),
then offer it in `/admin/rilis` (with release notes, if you like). Members who run an older version see "Perbarui ke
<next>" in Aplikasi saya, which opens the installer with the app and Worker name filled in. The page shows "akan
diperbarui dari versi X ke Y"; secrets, accounts, and data stay. When the new version adds database migrations the
owner backs up first (Admin > Backup of that app) and ticks the box. An app installed before installations were recorded
is upgraded by typing its Worker name in the installer; that records it.

An app has to answer `GET /api/version` to be upgraded this way. One installed before that endpoint existed (a release
before `main` had it) is updated once with `bun run deploy` from its branch; the installer can upgrade it from then on.
An installer in the same account as the app needs `global_fetch_strictly_public` (set in `wrangler.jsonc`), or its
probe is refused with error 1042.

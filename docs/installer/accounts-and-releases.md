# Accounts, installations, and managed releases

Date: 2026-11-18. Status: implemented on `usecase/installer`. Changes the installer of
`docs/decisions/0002-web-installer.md` (on `main`), which stored nothing and let anyone install.

## Decisions

1. **Installing needs an account** (username and password, the starter's auth). Members sign up while an admin has
   public signup on. `/app` is the members' side, `/admin` the operators'; the areas are no longer combined.
2. **The relay, the probe, and release zips need a session**, rate-limited per user instead of per IP. Nobody can use
   the installer as an anonymous proxy to the Cloudflare API.
3. **Installations are recorded, as metadata only**: Cloudflare account ID and name, Worker name, usecase, version,
   workers.dev address, dates. One record per Worker; an upgrade updates it and moves it to whoever upgraded (the one
   holding a token for the account manages the app now). A record goes with its account. Members remove a record from
   their list; that never touches Cloudflare.
4. **A record is checked against Cloudflare first**, with the member's token passed through like the relay: the token
   reaches the account, the account has the Worker, the release exists. So a member cannot take over another member's
   record by naming a Worker they do not control.
5. **No token and no app secret is ever stored by the installer.** Keeping app secrets would make the installer one
   place to leak every app's encryption keys, and would make "your data stays in your account" untrue.
6. **The recovery kit is kept in the user's own account**, in Workers KV (free, nothing to turn on, unlike R2): a
   namespace `<worker>-kit` bound to no Worker, one key. An upgrade adds its new secrets to it. The download becomes
   optional; when KV refuses, the page asks for the download as before. Anyone with access to that Cloudflare account
   can read the kit, which is acceptable: they can reach the data anyway.
7. **Admins decide what members see.** Per usecase: visible or hidden (new usecases are hidden), the offered version,
   title and description over the release's, order, featured, an icon from a fixed set, a category (keluarga,
   pribadi, usaha, komunitas, pendidikan; the landing page filters by it), a screenshot. Manual is the default and
   pins the admin's chosen version. Admins can opt in per app to follow the highest version in R2 with valid release
   metadata, a ZIP and its checksum. The catalog, update offers and downloads use the same rule; an incomplete upload
   does not displace the previous release. Notes belong to the version actually offered. A hidden usecase cannot be
   installed anew but still upgrades for members who run it. Members choose when to upgrade, and only to a newer
   version: migrations cannot be undone.
8. **Admins see every installation** and how many run each version, without any access to the apps.
9. **A landing page at `/`** for non-technical visitors, in Indonesian, under the name Websiap. It sells ease first
   (apps ready to use for families, businesses, and communities, no coding, no server); that the data stays in the
   visitor's own account is the difference from a usual online app, shown in its own section for those who doubt.

## Not done

- Sign-in by email and password reset by email (an admin resets passwords).
- Turnstile on signup: added if signup is abused.
- Signup does not follow `?next=`, so a new visitor who picked an app on the landing page lands on `/app` after
  signing up and picks it again. Fixing it is a change to the starter's auth screens on `main`.

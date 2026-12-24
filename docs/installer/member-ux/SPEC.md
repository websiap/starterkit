# WebSIAP member experience: discover, install, open

**Status:** Direction approved. See the plan for implementation progress. [Plan](./PLAN.md) · [Handoff](./HANDOFF.md)

## 1. Who and why

A family, shop or community member wants to find a useful app and open it again tomorrow. They should understand where their data lives and what they authorize without learning how to operate a Worker.

This follows the [first UI/UX pass](../ui-ux/SPEC.md). Keep its mobile navigation, loading states, password inputs, progress feedback, confirmations and return links. Change the order of decisions and the prominence of actions, not the deployment engine.

**Success criteria:** A new member can compare apps before granting access, understand prerequisites before continuing, and finish first setup. A returning member can open a working app in one action without reconnecting Cloudflare. A member managing a domain sees only a connection method that can do that job.

## 2. Decisions and boundaries

- **Discovery first:** `/app/pasang` starts with the catalog, including when the member already has a connection. A specific app link starts at its details; one from the app's own public page, which has shown them, starts at the install form (website SPEC §3.5). Keep `/` public and installation member-only.
- **Open first:** `/app` is a launcher. Management, updates and technical details are secondary to using a ready app.
- **Navigation:** keep the routes. Use `Aplikasi`, `Jelajahi`, `Cloudflare`, `Lainnya` on phones. Use `Aplikasi saya`, `Jelajahi aplikasi`, `Akun Cloudflare` in the sidebar. Choose the lightweight account option: leave profile, theme and sign-out in the existing account menu rather than build a second profile page.
- **D1 from the prior spec:** align the member area, login and signup with the landing brand. **D2:** group backup and kit under `Cadangan & pemulihan`, keeping distinct tasks and deep links. No change to authentication policy or signup availability.
- **Out of scope:** `/admin` redesign, a new catalog service or metadata schema, billing, extra OAuth scopes, vault or relay changes, new analytics and starter-wide UI changes. Do not deploy or publish as part of this work.

## 3. Discover before connecting

`Jelajahi → Detail aplikasi → Hubungkan / pilih akun → Atur alamat → Pasang → Buat admin aplikasi`

### Catalog and details

1. Browse, search, filter and read details without a Cloudflare connection or downloading a release ZIP. Preserve the published order, category filters and existing search behavior. Going back from details restores the list, filters and position.
2. Use the existing `Offer`: screenshot with a stable icon fallback, title, description, category and relevant prerequisites. Put version, release notes and package/Worker sizes in details, not ahead of benefits. Omit missing optional content; do not invent features, audiences or prices.
3. Show on public and member cards in a few words that an app needs a payment method or a paid plan, and all requirements in details **before authorization**. For R2, say that the app stores files, that Cloudflare wants a payment method, and that use above the free amount is billed (`R2_NOTICE`). Explain Vectorize when required. Do not turn a Worker size check into a guarantee that the whole app will be free.
4. `Pasang` starts the connection or account selection for that app. With one eligible active account, show its name and `Ganti akun` without asking for another login. With multiple accounts and no explicit target, require a choice. Never silently substitute another account for a requested one.

| State | Expected response |
| --- | --- |
| Loading | Skeleton; no empty message or connection request. |
| Published catalog empty | `Belum ada aplikasi yang bisa dipasang.` No new-install authorization prompt. |
| No search/filter matches | Show an action to clear filters without losing the catalog. |
| Request failed | `Daftar aplikasi gagal dimuat.` + `Coba lagi`; retry in place without clearing filters or selection. |
| Selected offer unavailable | Explain that it is unavailable and offer a way back to the catalog. Do not select another app automatically. |

Keep `?app=`, `?worker=`, `?account=`, auth `?next=` and OAuth resume working. A valid upgrade of an existing hidden app must not depend on the public list or make that app discoverable. A return to a management task must bypass the new-install funnel. Preserve the chosen app after authorization without starting deployment automatically.

### Connection and trust

- At the point of need, explain the three accounts: WebSIAP manages installations; Cloudflare runs the app and stores its data; the app's own admin controls that app. Do not imply the member needs WebSIAP admin rights.
- When OAuth is configured and sufficient, use one primary `Lanjutkan ke Cloudflare` action on phone and desktop. Explain the one-hour, current-tab connection, link to free Cloudflare signup, and keep permission details accessible. Put help for people without a Cloudflare account first, and the API token guide behind a disclosure under the button.
- If OAuth is unavailable or insufficient, show the API token path directly. For `Domain`, explain why domain permissions are needed. The account bar and task must share **one** connection prompt; never offer generic OAuth as the recommended fix for missing zone access.
- Distinguish disconnected, expired, missing permissions, canceled authorization and connection errors. Keep the relevant account and task visible with an actionable retry or cancel. Never claim an app is down just because a connection expired.
- Explain transmission separately from storage on `/`, in the installer and in permission help: `Token digunakan untuk meneruskan permintaan ke Cloudflare melalui WebSIAP. Jika Anda mengaktifkan sinkronisasi, token dienkripsi di browser sebelum disimpan.` Do not claim the server cannot read a live request token. Keep OAuth tokens out of sync; preserve vault encryption and permission-loss confirmation.

### Configure and finish

Use `Nama alamat aplikasi` with the existing URL preview, naming validation and warning about the fixed name. Keep required inputs and warnings visible; move generated secret names, resource identifiers and implementation details into `Informasi teknis`. Do not hide costs, irreversible changes or recovery instructions there.

Preserve name collision and upgrade checks, required backup confirmation, automatic recovery-kit storage (see below), progress, safe retry and navigation warnings. Distinguish an installation that succeeded but could not be recorded from a failed deployment. On a new install, lead with `Buka aplikasi dan buat admin`, explaining that this creates the first admin **of that app**. Keep copy-address and return-to-launcher actions. A successful upgrade should offer opening the app, not creating another admin.

**Recovery kit:** there is one primary action (`Pasang …` or `Perbarui …`), with no separate prepare step. The kit (new secrets only, on an upgrade) is saved to the member's own Workers KV as the first part of the install, shown in the progress list. If that save fails, the install stops before anything is deployed, shows the error and offers `Coba lagi`. There is no download option or `saved it` confirmation in the install flow; the member downloads the kit later from `Aplikasi saya`.

## 4. Open and manage

### Launcher `/app`

- Empty: one clear invitation to `Jelajahi aplikasi` and a short explanation in the new order. Do not lead with Cloudflare authorization.
- Ready: name, address, readable `Aktif` status, primary `Buka aplikasi` and secondary `Kelola`. A pending update adds a clickable `Pembaruan tersedia` notice without replacing Open. Keep the verified custom domain as the preferred open address.
- Setup pending: `Belum siap digunakan` and primary `Selesaikan pengaturan` leading to the existing app-admin setup. Avoid an orphaned third button on narrow cards.
- Checking or unreachable: show the actual probe state in text. Do not infer downtime from missing management credentials or imply availability before checking. When relevant: `Hubungkan Cloudflare untuk mengelola aplikasi.`

### Management `/app?view=<id>&tab=<task>`

On phones replace the horizontal tab hunt with a vertical task list and a labeled back action inside the existing detail surface. On desktop keep tasks visible or use the same list. Show one update action per view, one copyable primary address, and a separate workers.dev address only if different. Move version and Worker metadata out of the main actions.

| Existing tab key | Member destination |
| --- | --- |
| `ringkasan` | Overview and task list |
| `perbarui` | `Pembaruan` with existing notes and safeguards |
| `pemakaian` | `Pemakaian & kuota` |
| `domain` | `Alamat & domain` |
| `backup` | `Cadangan & pemulihan` → `Cadangan data` (app contents) |
| `kit` | `Cadangan & pemulihan` → `Kit pemulihan` (secrets for reinstall or migration, not a data backup) |
| `admin` | `Akses admin` for the installed app |

Keep direct links, legacy redirects, OAuth returns, focus restoration and busy-operation guards. Do not issue codes, fetch sensitive kit contents or start destructive work just by opening the task list. Keep `Hapus dari daftar` clearly separate from `Hapus aplikasi` under `Penghapusan aplikasi`, including existing confirmations and information about retained resources.

### Cloudflare `/app/akun`

Lead with account names, connection state and relevant actions. Show `Gunakan di perangkat lain` when applicable to an API token, not a long vault explanation before the first connection. Explain whether disconnecting removes a synced token or affects other accounts before confirmation. Keep account usage links (`?id=`), quota context and the distinction between a reference allowance and a bill.

## 5. Visual and accessibility requirements

Use the original WebSIAP wordmark and W monogram from `public/brand/`. The brand red is `#DF4339`. Keep the landing actions red. For login, signup and members use option B: navy `#244578` on light surfaces and `#9DC3FF` on dark surfaces, straight 3px navigation indicators, distinct icon colors, green for success and outlined destructive actions. Use white lettering in the dark wordmark. Respect uploaded branding, light/dark themes and readable contrast; do not apply the landing stylesheet wholesale to the SPA. Keep Indonesian labels and errors, visible keyboard focus, accessible names for icon actions, text alongside status colors, and reduced-motion behavior. At 360 px, critical actions must remain visible or reachable without horizontal scrolling or bottom-bar overlap.

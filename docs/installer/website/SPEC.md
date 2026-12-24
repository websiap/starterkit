# WebSIAP public website: understand, try, install

**Status:** the user allowed the build on 2026-12-24 (local commits only). Open questions use their recommendation until the user answers. [Plan](./PLAN.md) · [Prototype](../prototypes/index.html) · [Handoff](../HANDOFF.md)

The prototype is in Indonesian and shows the intent; this file wins where they differ. What is built: the plan. It replaces the landing page of [ui-ux](../ui-ux/SPEC.md) and changes [tags](../tags/SPEC.md) §4.3 (see §4.1) once approved. The member area follows [member-ux](../member-ux/SPEC.md) and does not change.

## 1. Scope

For owners of small businesses, schools, mosques, neighbourhood groups and families, not technical people. A visitor should understand what they get, try it, and know the whole effort before making an account.

What was wrong (production, 2026-12-24): 33 apps, none with a screenshot, 25 with the default icon, no demo; 16 need R2; developer tools sit between apps for ordinary people; Cloudflare is not named in the hero; no contact, guide, about or privacy page.

**In scope:** the public pages of §3, the app page data and WhatsApp settings of §4, caching, and page metadata. **Out of scope:** the installer and `/app`, `/admin` beyond the new fields, signup policy, payments, visitor analytics, a chat widget, other languages, and the demos themselves (§6 is a proposal with its own approval).

**Message:** own your kiosk, do not rent a stall (*punya kios sendiri, bukan menyewa lapak*). The data is in the owner's Cloudflare account, there is no subscription to WebSIAP, the app keeps running if WebSIAP stops, and the effort is once, at the start.

**Copy rules**
- No invented testimonials, user counts, logos or identity. No install time and no "gratis selamanya".
- Say `akun Cloudflare`, never only `akun Anda`, where Cloudflare is meant.
- Say wherever cost comes up that file storage (R2) needs a payment method and that use above the allowance can be billed.
- No `wrangler`, `token`, `Vectorize`, `R2` or `Worker` on Beranda, app pages or Kenapa Cloudflare.
- Privacy: accuse no other developer and name no competitor. Never `100% aman` or `tidak mungkin bocor`. The claim is only that the contents of all users' apps are not gathered in one place of ours.
- `Kode programnya bisa dilihat siapa saja` stands only while the repository is public (checked 2026-12-24: `websiap/starterkit` is public, without a license). Never `open source`.
- A page never shows or promises an app that is not in the catalog.
- A screenshot is the real app with fictional data; its caption says so.

## 2. Roles and access

| Role | Sees | Changes |
|---|---|---|
| Visitor, member | Public pages, for visible apps with an offered version | Nothing |
| Admin | The same, and the fields of §4 in `/admin/rilis`, `/admin/tag` and `/admin/settings` | App page data, screenshots, tags, WhatsApp settings |

Admin writes go through `/api/admin/**` as today. A hidden or unknown app answers 404 on `/aplikasi/<usecase>`, like a missing page.

## 3. Pages

| Path | Page | Prototype | Data |
|---|---|---|---|
| `/` | Beranda | `beranda.html` | Catalog, tags, demo address, card picture, WhatsApp settings |
| `/aplikasi/<usecase>` | One app | `aplikasi-bimbel.html` | That app's release, page data, screenshots, WhatsApp settings |
| `/kenapa-cloudflare` | Kenapa Cloudflare | `kenapa-cloudflare.html` | Static text, WhatsApp settings |
| `/data-anda` | Data Anda (§3.6) | `data-anda.html` | Static text, login mode, WhatsApp settings |
| `/panduan`, `/biaya`, `/tentang`, `/privasi`, `/ketentuan` | §3.4 | outline only | Static text; Tentang needs the owner's data |

All pages are server-rendered and work without JavaScript. They share one header, one footer and one stylesheet (`landing.css`, extended), applied by path in `src/project/head.tsx`. A footer link appears only once its page exists.

### 3.1 Beranda

In order:
1. **Hero.** `Aplikasi milik Anda sendiri, tanpa langganan bulanan.` / `Untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop.` The main action is the demos; the second is the steps. A line under them links to Kenapa Cloudflare.
2. **Demos.** Featured apps with a demo address, in the admin's order; those without R2 first. On phones a row to swipe. While no app has a demo, this section shows the featured apps with `Lihat <app>` only, and the texts that say `coba demo` are left out; with no featured app it is left out. A card without a picture shows its icon beside the name, never an empty frame, and the phones in the hero appear only when a featured app has an `hp` screenshot.
3. **Privacy.** `Catatan keluarga sebaiknya tidak dititipkan ke orang yang tidak Anda kenal`, three kinds of data (health, money, documents), what a leak means, and what WebSIAP does differently, for a visitor who does not know us either. It names no app. It links to Data Anda and says that a weak password or a fault in an app can still open one owner's data.
4. **Catalog by need.** One group per pinned tag, one row per app (name, one line, `Tanpa kartu`). An app is listed once, under its first pinned tag. Groups of a technical tag are folded at the end under `Untuk yang paham teknis`. Apps without a pinned tag go in a last group `Lainnya`. A checkbox (CSS only) hides apps that need R2 and groups that become empty.
5. **Kios** in one paragraph, linking to Kenapa Cloudflare, which now holds the comparison.
6. **Steps.** Signing in to WebSIAP (§3.5), Cloudflare account and its confirmation email, permission, address and install, the app's own admin; beside them the extra step for apps with files.
7. **WhatsApp help** (§4.3), four questions (who sees the data moved to Data Anda), closing action, footer.

`Tanpa kartu` means the offered release has no `r2Buckets` and fits the free Workers plan (`worker.freePlan`). Other apps on the demo cards say `Perlu metode pembayaran`. Both are computed, never typed.

### 3.2 App page

Name, tagline, labels, version; `Coba demo` (only with a demo address, opens in a new tab), `Pasang <app>` (today's install link, through login when needed); for whom; screenshots with captions; what it does; what it needs and costs (computed from the release: accounts, R2, Workers size); where its data is stored and sent (§4.4); install; WhatsApp help naming the app. A section without data is left out, so an app with nothing filled in still has a correct page from its description and release.

### 3.3 Kenapa Cloudflare

What it is; the benefits; what the owner is responsible for (password, backups, updates, allowance); when Cloudflare asks for money; when WebSIAP does not suit somebody; WhatsApp help.

Facts, read from Cloudflare's documentation on 2026-12-24; check again before publishing:
- Workers Free allows 100,000 requests a day. SQLite Durable Objects allow 5 million rows read and 100,000 written a day, **per account**, so all apps of one account share them. Past a row limit, the account's objects cannot start until 00:00 UTC (07.00 WIB). [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- R2 includes 10 GB-month, 1 million Class A and 10 million Class B operations a month; more is billed. Enabling it goes through a checkout. [Pricing](https://developers.cloudflare.com/r2/pricing/) · [Start](https://developers.cloudflare.com/r2/get-started/) That the checkout wants a payment method is what this project has seen (`R2_NOTICE`); the page does not say it.
- The pages link to the prices and never copy them: R2's storage price changes on 2027-01-01.

### 3.4 Outlines

- **Panduan:** steps with pictures for the Cloudflare account (`#akun-cloudflare`, linked from the connect form), its workers.dev address (`#alamat`; the installer makes it, the steps are for when it cannot), connecting, installing, enabling file storage, first admin, backup, update, moving to an own domain; what to do when a step fails.
- **Biaya:** what WebSIAP charges (nothing now); the free allowance in everyday words; when it stops and when it bills; how to watch use (`Pemakaian & kuota`); links to official prices.
- **Tentang & Kontak:** who makes WebSIAP and why, contact, hours, relation to Cloudflare (none).
- **Privasi** is the formal policy; Data Anda explains the same in everyday words, and the two must agree. It also covers what someone who took over our site could do, including offering a false update, which installs only when the member starts it. It says what WebSIAP stores (the account data below, installations with account, name, version and address, encrypted synced tokens), what passes through but is not stored, who processes it, how long, how to delete it, and what happens to a WhatsApp chat. The account data follows `auth.loginMode`. `google-only`: the Google account ID, email address, name and profile picture address that Google sends at sign-in, the username made from the email address, and no member password. `password`: username and hashed password, plus the Google data for whoever signs in with Google while that is on. If the mode ever changed, the page names both, because older accounts keep their data.
- **Ketentuan:** what each side is responsible for, limits of the free help, no uptime promise, each app's license, changes to the terms.

### 3.5 Signing in

Production signs members in with Google only (checked 2026-12-24); the prototype shows that case. The texts follow the public settings `auth.loginMode` and `auth.publicSignup`, which every page already has:

| Mode | Header, signed out | Step 1 on Beranda | Account line on an app page |
|---|---|---|---|
| `google-only` | One button `Masuk` to `/login`; no `Daftar`, since `/signup` only redirects there | `Masuk ke WebSIAP dengan Google`: the account is made at the first sign-in, without a new password | `Akun Google` |
| `password` | `Masuk` and `Daftar` (`/signup`) | `Daftar di WebSIAP`: a username and password | `Akun WebSIAP` |

- The line above the steps names the same accounts. A signed-in visitor sees `Aplikasi saya` in both modes.
- With `auth.publicSignup` off, there is no `Daftar`, and step 1 says `Pendaftaran akun baru sedang ditutup.`

The way on, the same in both modes: `Pasang <app>` leads to `/app/pasang?app=<usecase>&pasang=1`, through `/login?next=` for a visitor. That address opens the install form itself; the catalog and its details drawer stay for members who browse there, and for an app that is not offered. The form first helps people without a Cloudflare account, then offers `Lanjutkan ke Cloudflare`, with the API token under it for when the button fails. If an app stores files and that storage is off, the form says so, links to Cloudflare, and tests again with `Periksa lagi`, without a second approval.

### 3.6 Data Anda

What is stored where; who can see it; what a leak at WebSIAP would and would not expose; `Kenapa saya harus percaya WebSIAP?`; withdrawing the permission; deleting everything. The Google wording and the list of stored account data follow `auth.loginMode` (§3.5).

The leak section says in one plain sentence that whoever takes over our site could misuse a permission that is still active, also to read an app's contents, and links to withdrawing it. The risk of a false update is explained on Privasi, not here: a warning here would make people avoid updates that close holes (user, 2026-12-24).

Every claim and where it comes from (read 2026-12-24). Check again when one of these files changes:

| Claim | Source |
|---|---|
| WebSIAP keeps the Google ID, email, name and picture address | `auth_google_identities`, `users.profile_email`, `display_name`, `avatar_url` (`src/features/auth/plugin.ts`, `googleLogin` in `server.ts`) |
| It keeps account ID and name, Worker, app, version, address and domain of each installation; its admins can list them | `installer_0001`, `installer_0004` in `src/features/installer/plugin.ts`; `allInstallations` in `server.ts` |
| A synced permission is locked in the browser; we never get the passphrase. Guessing a weak one offline is possible | `deploy/vault.ts` (PBKDF2, 600,000 rounds, at least 10 characters; AES-GCM), `installer_vaults` |
| Permission, app keys and API answers pass through and are not stored or logged | `relay.ts`, `codes.ts`, `usage.ts`, `verify.ts`, `uninstall.ts`; the page sends app keys with the script upload (`deploy/script.ts`) |
| The recovery kit is in the member's own KV | `deploy/kit.ts` |
| A backup downloads from the app itself, with a code WebSIAP makes, sets and forgets | `codes.ts`, `app/Tabs.tsx` |
| The permission could be used to change an app and so read its data | `SCOPES` (`workers-scripts.admin`) and `apiTokenLink` in `deploy/oauth.ts` |
| An update is code made by WebSIAP and runs only when the member starts it | The upgrade in `app/Upgrade.tsx`; no RPC method, alarm or schedule in the installer upgrades an app |
| Installed apps do not report to WebSIAP; Shopkit reads region data from `wilayah.websiap.my.id` when its admin refreshes it | Search of the source of all 33 offered releases for our address; only Shopkit has one (`region-data.ts`) |
| WebSIAP asks an app for its version and whether setup is done, when the member opens Aplikasi saya | `probeApp` in `verify.ts`, `app/Home.tsx` |
| `Putuskan koneksi` forgets the permission here, not at Cloudflare | `forgetAccount`; only deleting the account (§3.7) withdraws one |
| Deleting an app removes its database; R2 buckets and Vectorize indexes stay and are named | `uninstall.ts` |
| A member deletes their own WebSIAP account; installations and the synced permission go with it | §3.7; `account.ts`; `ON DELETE CASCADE` |
| Deleted data stays 30 days in the database history at Cloudflare | Cloudflare's documentation, §3.7 |
| WhatsApp chats are held by whoever answers | Not in the code; shown only while help is on, but Privasi always names it once help has been offered |

**Not confirmed:**
- The one-hour life of a `Hubungkan Cloudflare` permission comes from this project's own tests (`deploy/oauth.ts`). Cloudflare documents the page to revoke it earlier: [Authorizing an application](https://developers.cloudflare.com/fundamentals/oauth/authorizing-an-application/) (read 2026-12-24).
- The path to delete an API token (My Profile, API Tokens) is documented for listing and rolling, not for deleting.
- How soon Cloudflare erases the data of a deleted app is not known, so the page does not say.
- The search covers source code, not measured traffic.

### 3.7 Hapus akun saya

`/app/profile?hapus=1`, a view of the profile page (`/app/hapus-akun`, which the public pages link to, leads there). Reached from the bottom of the profile page (`Hapus akun saya`), Data Anda and Privasi; not in the account menu (user, 2026-12-24). A signed-in person deletes only their own account; there is no id in the address or the request that could name another's.

**Said on the screen before the button:**

| Part | What it says |
|---|---|
| Dihapus | The account (named: name and email or user name), its sign-ins on every device, the list of its N installed apps, the synced Cloudflare permission when there is one, and MCP connections |
| Tetap ada | The apps and what is in them, each named with its address, at the member's own Cloudflare account; they keep running. Who wants them gone deletes them first, in Aplikasi saya |
| Cadangan kami | Cloudflare keeps the history of our database for [30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) (read 2026-12-24). Copies we downloaded: `installer.backupRetentionDays`, or that the period is not decided while it is 0 |
| Izin Cloudflare | One given on Cloudflare's page and still in this tab is withdrawn by us; one from another tab or device ends by itself after about an hour. An API token must be deleted by the member, with a link: Cloudflare lets only a token with that right delete tokens, and ours does not ask for it |

**Confirming:** typing `HAPUS`, and signing in again:
- An account linked to Google: a session at most 10 minutes old. An older one gets `Masuk lagi dengan Google`, which comes back here. The page then says when that sign-in was another account.
- An account with a password: the password, with the limit on attempts that the backup has (5 in 15 minutes).

**The rule on the server** (`account.ts`): one transaction checks the session, the confirmation and the last admin again, and deletes the user row. Sessions, Google link, installations, vault and MCP grants go with it (`ON DELETE CASCADE`), settings keep their value without the name of who changed them (`SET NULL`), and the counters of failed sign-ins under the account's name or number go too. No other table names a member. The last active admin gets 409. No migration.

**After that:** the browser forgets its Cloudflare permissions, the cookie is cleared, and our server asks Cloudflare to withdraw the ones it was sent (`/oauth2/revoke`, published in Cloudflare's [discovery document](https://dash.cloudflare.com/.well-known/openid-configuration)). A permission is passed through, never stored or logged. When Cloudflare does not answer, the account is still deleted, and `/akun-dihapus` says that the permission was not withdrawn and where to do it. That page also lists what only the member can do: the API token, the link at Google, and the apps. It is in no menu or sitemap, and sends a signed-in visitor to `/app`.

Signing in again later makes a new, empty account.

## 4. Data and admin

### 4.1 App page data

Migration `installer_0008_app_pages` (append only) adds to `installer_apps`:

| Column | Form label | Rule and message |
|---|---|---|
| `summary` | Ringkasan satu baris | at most 80 characters. `Ringkasan maksimal 80 karakter.` Empty: the description, cut |
| `tagline` | Kalimat pembuka | at most 160. `Kalimat pembuka maksimal 160 karakter.` Empty: the description |
| `audience` | Untuk siapa | one per line, at most 6 of 100 characters. `Untuk siapa: isi paling banyak 6 baris, masing-masing 100 karakter.` |
| `features` | Yang bisa dilakukan | one per line, at most 12 of 120. `Yang bisa dilakukan: isi paling banyak 12 baris, masing-masing 120 karakter.` |
| `demo_url` | Alamat demo | empty or `https://`, at most 200, no user name or password in it. `Alamat demo harus diawali https://.` |
| `data_sent` | Dikirim ke mana | §4.4 |
| `data_sent_version` | Diperiksa pada versi | §4.4 |

and to `installer_tags`: `technical` (`Kelompok teknis`, off by default; on for `developer`).

No new group field: the pinned tags already are the groups. To match the prototype an admin puts the right pinned tag first on each app (`developer` first on CMS, Feedback, Mailbox, Memokit and VaultKit). `/?tag=` and `?kategori=` links open the full page; filtering by tag stays in `/app/pasang`. This changes tags SPEC §4.3 and TC-06.

### 4.2 Screenshots

New table `installer_screenshots`: `id`, `usecase`, `key`, `caption` (1 to 80 characters, also the alternative text), `kind` (`hp` or `laptop`), `sort`. At most 8 per app: `Maksimal 8 tangkapan layar per aplikasi.` Missing caption: `Isi keterangan gambar.` Files follow today's upload (PNG, JPEG, WebP, 2 MB, under `_media/`). The existing single screenshot stays as the card picture; without one the card shows the icon. Upload WebP at most 1200 px wide; the form says so.

### 4.3 WhatsApp help

A section `Bantuan WhatsApp` in `src/features/installer/settings.ts`, so the starter's `/admin/settings` draws the form (prototype `admin-bantuan.html`). None is a `public` setting: those go to every visitor whatever they say, and a number whose help is off must not. Pages ask `installerPublicState`, which gives a part only when it is complete (`site.ts`), and never a hidden app.

| Setting | Label | Rule |
|---|---|---|
| `installer.whatsappOn` | Tampilkan bantuan WhatsApp | off by default; the section's `toggle` |
| `installer.whatsappNumber` | Nomor WhatsApp | empty, or an Indonesian mobile number as `08…`, `+62…` or `62…`; else `Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890.` |
| `installer.whatsappMessage` | Pesan pembuka | 1 to 300 characters (`Isi pesan pembuka.`), default `Halo WebSIAP, saya ingin bertanya tentang {aplikasi}.` |
| `installer.whatsappHours` | Jam membalas | at most 80 characters; empty: not on any page |
| `installer.whatsappRetentionDays` | Obrolan dihapus setelah (hari) | 0 to 3650; 0: Privasi names no period |

- Shown only when on **and** the number is valid. Otherwise no button, link or block about WhatsApp help is in the HTML of any page. (An app's own feature list may still name WhatsApp.)
- A link is `https://wa.me/<62…>?text=<message>`. `{aplikasi}` becomes the app's title, or `aplikasi WebSIAP` on other pages. Nothing else about the visitor is sent, and no WhatsApp script is loaded.
- The text says `sementara ini gratis`, and that WebSIAP never asks for a password or login code. That is a rule for whoever answers, too.

### 4.4 Where an app's data goes

**Data disimpan di mana** is computed: `Di akun Cloudflare Anda, di database milik aplikasi ini`, plus file storage when the release has `r2Buckets` and the search index when it has `vectorize`.

**Dikirim ke mana** is typed by an admin in the release editor (prototype `admin-data-aplikasi.html`): up to 12 rows of `Layanan` (60 characters), `Data yang dikirim` (160) and `Kapan` (`Selalu`, `Saat tombolnya ditekan`, `Hanya kalau Anda nyalakan`), stored as JSON in `data_sent`; and a switch `Sudah diperiksa, tidak ada layanan lain` with the version that was checked (`data_sent_version`, null while off). Messages: `Isi nama layanan dan data yang dikirim.` · `Maksimal 12 layanan per aplikasi.` · `Versi yang diperiksa tidak ada.`

| State | The page shows |
|---|---|
| Not checked, no rows | `Belum kami periksa. Jangan anggap tidak ada data yang dikirim.` |
| Not checked, with rows | The rows and `Daftar ini belum selesai kami periksa.` |
| Checked, with rows | The rows and `Diperiksa pada versi X.` |
| Checked, no rows | `Kami tidak menemukan pengiriman ke layanan lain. Diperiksa pada versi X.` |
| Checked, but another version is offered | The same, and `Versi yang dipasang sekarang Y, jadi daftarnya bisa berubah.` |

The box is never left out, unlike other empty sections. Today no app can be `Checked, no rows`: every offered release loads its font from Google Fonts, which gives Google the IP address of each device that opens it. The starter also brings Google sign-in and AI assistants (MCP), both off until the owner uses them. An empty form offers these three rows with one button (`Isi dengan yang umum`); they are never filled in by themselves, so saving something else claims nothing. Bimbel's list in the prototype was read from the source of 0.3.0.

### 4.5 Facts only the owner has

The same file, sections `Tentang & Kontak` and `Privasi, Ketentuan, dan lisensi`. Nothing is invented: while a fact is missing, the page or sentence that needs it, and its links, are left out.

| Setting | Needed for |
|---|---|
| `installer.ownerName`, `installer.contactEmail` | Tentang, Privasi, and Ketentuan: none exists without both |
| `installer.aboutStory` | Tentang exists only with it. `installer.ownerCity` is optional |
| `installer.privacyOn`, `installer.backupRetentionDays` | Privasi: switched on, and more than 0 days |
| `installer.termsOn` | Ketentuan |
| `installer.licenseName`, `installer.licenseUrl` | The sentence about the license |
| `installer.sourceUrl` | `Kode programnya bisa dilihat siapa saja`. Default: the public repository; empty it if that becomes private |

## 5. Caching and metadata

- One call, `installerPublicState`, gives the visible apps, the tags, and the site facts. The isolate keeps it for 60 seconds (`landing/page.tsx`). A request with a session cookie always gets the live state, which then replaces the kept one: an admin sees a change at once, visitors within a minute. So no write has to clear it, whichever way it came in (form, MCP, settings).
- The session is asked for only when the request has a cookie. What was read from R2 keeps its own cache (`catalogReads`).
- Pages send `Cache-Control: private, no-cache`, because the header depends on the session.
- **At 10,000 anonymous visits a day** (one page each): 10,000 Worker requests; 10,000 calls to the `Db` object for the public settings (starter middleware) and at most 10,000 for the state, of 100,000 free. Apps, tags, and public settings come from the object's memory. The 15 site settings are single indexed reads: at most 150,000 rows if no isolate ever kept anything, 3% of the 5 million free, and far fewer in practice. No page scans a table per visit, and none writes.
- Screenshots: the URL names the file, so send `max-age=31536000, immutable`; answer from `caches.default` before touching the database or R2. Load all but the first picture lazily. A first visit to Beranda makes about 6 Worker requests (page and 5 pictures), so 10,000 new visitors a day use about 60,000 of 100,000 requests. **Past about 15,000 a day, move pictures to static assets, which are not counted.**

| Page | Title | Description |
|---|---|---|
| `/` | WebSIAP: aplikasi milik Anda sendiri, tanpa langganan bulanan | Aplikasi untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop. |
| `/aplikasi/<usecase>` | `<App>: <summary> \| WebSIAP` | The tagline, at most 160 characters |
| `/kenapa-cloudflare` | Kenapa Cloudflare? \| WebSIAP | Kenapa aplikasi WebSIAP dipasang di akun Cloudflare milik Anda, apa untungnya, apa tanggung jawabnya, dan kapan WebSIAP tidak cocok. |
| `/data-anda` | Data Anda: di mana disimpan dan siapa yang bisa melihat \| WebSIAP | Di mana isi aplikasi Anda disimpan, apa yang dicatat WebSIAP, apa yang terbuka kalau WebSIAP bocor, dan cara mencabut izin atau menghapus semuanya. |
| §3.4 | `<Page> \| WebSIAP` | One sentence, written with the page |

Each page has one `h1`, a canonical address without query, and Open Graph title, description and picture. `/sitemap.xml` lists the static pages that exist and every visible app; `/robots.txt` keeps crawlers out of `/app`, `/admin` and `/api/` (but allows `/api/media/`) and names the sitemap. Copy both files' approach from `usecase/donations` (`sitemap.xml.tsx`, `robots.txt.tsx`, `page-head`). Cloudflare already serves its own `robots.txt` text on the domain: check after the deploy that both parts are there. The starter's renderer writes `<title>` from the site title: `setPageHead` (`src/project/page-head.ts`) gives this one request the page's title there, so `main` needs no slot.

## 6. Demos (proposal, needs its own approval)

- **Whose account:** a Cloudflare account of WebSIAP used only for demos. Never the account of `websiap.my.id`: free limits are per account, so a busy demo could stop the site. The five demos share one allowance.
- **Files:** BukuWarga, Mizwala and Donasi bind R2, so that account needs a payment method. Set a billing alert and refuse uploads in demos.
- **Entry:** `Coba demo` opens the demo with one button, `Masuk sebagai <peran>`. No password is shown. Bimbel, Resto and BukuWarga use a non-admin role; Mizwala opens the TV screen, Donasi its public page.
- **Risk:** a shared login lets a visitor change the password, invite users, change settings, or publish text and links others see. Hiding the password is not enough. This needs a **demo mode** in the starter (a Worker variable, off by default) that signs visitors in, refuses password, account, settings, backup, MCP, upload and outgoing-message actions on the server, shows `Demo: data contoh, dikembalikan setiap malam`, and sends `noindex`. Look first at what `adminAccess` already covers (`/api/admin/**` only).
- **Reset:** every night, at 01.00 WIB, a scheduled GitHub Action installs the offered release anew and fills it through the app's HTTP API. Bimbel and Donasi have a seed (`scripts/seed.ts`); Resto, BukuWarga and Mizwala need one. Seeds hold fictional data only, with phone numbers that belong to nobody.
- **When a demo is down:** the admin clears its address and the button disappears. The link is not checked per visit.
- **Order:** Bimbel, then Resto (no R2, one role each), then the other three.

## Decisions

1. **2026-12-24 (user):** the audience is ordinary people, not technical people.
2. **2026-12-24 (user):** WebSIAP helps with installing over WhatsApp, free for now; an admin sets it.
3. **2026-12-24 (user):** demos start with Bimbel, Resto, BukuWarga, Mizwala and Donasi.
4. **2026-12-24 (proposed, not confirmed):** groups are the pinned tags; no new category field.
5. **2026-12-24 (proposed, not confirmed):** the app address uses the existing usecase code (`/aplikasi/donations`), which never changes.

6. **2026-12-24 (user):** the site stresses data privacy, above all for family notes: a section on Beranda after the demos, a page Data Anda, and where each app's data is stored and sent.
7. **2026-12-24 (proposed, not confirmed):** the kiosk comparison moves to Kenapa Cloudflare and one question leaves the FAQ, so Beranda grows by only about 300 px at 360 px.

## Acceptance

| ID | Check |
|---|---|
| `TC-01` | `/` contains the hero sentence with `akun Cloudflare gratis`, and none of the forbidden words of §1. |
| `TC-02` | An app that needs no payment method shows `Tanpa kartu` on `/` and its page; one with them never does. |
| `TC-03` | Each visible app is listed once, under its first pinned tag; technical groups come last and folded; a hidden app is nowhere. |
| `TC-04` | `Coba demo` is only in the HTML of an app with a demo address; without any demo no text invites to one. |
| `TC-05` | `/aplikasi/<usecase>` answers 200 with only release data, leaves out empty sections, and answers 404 for hidden and unknown apps. |
| `TC-06` | Each rule of §4.1 and §4.2 refuses bad input with its message; a member gets 403. |
| `TC-07` | With help off, or on with an empty number, no page contains `wa.me` or the help block; with both set, the link holds the `62` number and the app's title. |
| `TC-08` | An invalid number or empty message is refused with its message and changes nothing. |
| `TC-09` | A visit without a session cookie does not ask for the session, and a second visit does not ask for the catalog state. |
| `TC-10` | Every page has its own title, description and canonical; the sitemap lists exactly the existing static pages and visible apps. |
| `TC-11` | A replaced screenshot has a new URL; the old file is deleted from the bucket. |
| `TC-12` | Migration 0008 keeps existing apps, tags and card pictures. |
| `TC-13` | Browser check: every page at 360 and 1280 px without horizontal overflow or console errors; keyboard reaches every action; the catalog works with JavaScript off. |
| `TC-14` | Browser check: at 360 px Beranda is less than half of today's height (about 26,000 px; the prototype is about 9,950). |
| `TC-15` | Before launch: somebody who does not know Cloudflare reads Beranda and can say in their own words where the data is, what it costs, and what they must do. |
| `TC-16` | With `auth.loginMode` `google-only`, `/` has no link to `/signup`, no `Daftar` button and no text asking for a username or password for WebSIAP; app pages name `Akun Google`; `/privasi` names the Google data. With `password`, `/` has `Daftar` and the username step. With signup off, neither mode invites to register. |
| `TC-17` | `/data-anda` answers 200 and is in the sitemap; no page contains `100% aman`, `tidak mungkin bocor` or `open source`. |
| `TC-18` | Each state of §4.4 shows its text; an app nobody checked never says that nothing is sent. |
| `TC-19` | Offering a newer version than the checked one adds the notice without an admin's action. |
| `TC-20` | `Data disimpan di mana` names file storage only for a release with `r2Buckets`, and the search index only with `vectorize`. |
| `TC-21` | Bad rows, more than 12 rows or an unknown version are refused with their message; a member gets 403. Text is shown as text, never as HTML. |
| `TC-22` | Review before launch: every row of the table in §3.6 is checked against the code that will be deployed, and the steps to withdraw a permission are tried on a real Cloudflare account. |
| `TC-23` | In each login mode the app page's `Pasang` leads through sign-in to that app's install form, also after the session ended. A hidden or unknown app opens no form. |
| `TC-24` | Deleting an account removes its sessions, Google link, installations, vault, MCP grants and attempt counters, and nothing of another member; every table with a reference to `users` is covered. |
| `TC-25` | It is refused without a session, from another site, without `HAPUS`, for another account than the one shown, with a wrong password (limited), and for a Google account whose sign-in is older than 10 minutes. Nothing is deleted then, and no permission withdrawn. |
| `TC-26` | The last active admin cannot delete itself; one of two can. |
| `TC-27` | A permission sent along is withdrawn at Cloudflare after the account is gone; if Cloudflare fails, the account is deleted all the same and the answer says so. |
| `TC-28` | The account can sign up again and starts empty; an app it had installed can be recorded again by whoever manages it. |

Where they are proven: `TC-01` to `TC-05`, `TC-07`, `TC-09`, `TC-10`, `TC-16` to `TC-20`, `TC-23` in `website.test.ts`; `TC-24` to `TC-28` in `account.test.ts`; `TC-06`, `TC-08`, `TC-11`, `TC-12`, `TC-21` in `app-pages.test.ts`.

## Open questions

| # | Question | Recommendation |
|---|---|---|
| 1 | Which WhatsApp number, who answers, and at what hours? | A number only for WebSIAP, not a private one; state the hours on Tentang & Kontak. |
| 2 | How far does the help go? | Guide the person while they press the buttons themselves. Never take over an account or ask for a password or code. The prototype says this. |
| 3 | Three of the five demo apps (BukuWarga, Mizwala, Donasi) need a payment method. Keep them on the front row? | Yes, clearly labelled, after Bimbel and Resto. Separately, look at whether those apps could run without file storage; that would help this audience most. |
| 4 | Launch before the demos exist? | Yes: with real screenshots and without the demo buttons, then switch on each demo as it is ready. |
| 5 | A separate Cloudflare account for demos, with a payment method for R2? | Yes. Start with Bimbel and Resto, which need none. |
| 6 | Tentang & Kontak: what may be published? Needed: name of the person or business, city, a short story, email, WhatsApp hours. | A real name and an email at the least. A page without them convinces less than no page. |
| 7 | Privasi and Ketentuan: who is responsible for the data, which email takes deletion requests, how long are inactive accounts kept, how long are WhatsApp chats kept? | Name one responsible person; delete on request; decide a fixed period. Have somebody with legal knowledge read both. |
| 8 | Does `Hubungkan Cloudflare` work in production? The handoff says it was never confirmed. | Test it before launch. If it fails, step 3 (`Izinkan WebSIAP memasang`) is not true for visitors: they must make an API token, which is much harder. |
| 9 | Technical group: are CMS, Feedback, Mailbox, Memokit and VaultKit right there? | Yes. They need technical knowledge, or are a test version (VaultKit). |
| 10 | Which license does the public repository get? Without one others may read the code but have no clear right to use or change it, and an owner has no written right to keep using their app. | Choose one before launch, with legal advice. Until then the page only says the code can be seen. |
| 11 | Every app loads its font from Google. Serve it from the app itself? | Yes, once on the starter's `main`, then release the apps. It removes the only thing every app always sends. |
| 12 | Beranda speaks of family health notes, money and documents, but the catalog has no app for them. Silsilah (family tree) is the nearest and is under review; Keluarga Kita has no code; Catat Bareng is hidden. | Keep the section, naming no app. When Silsilah passes its review, link it there. Do not advertise a family notes app before one is offered. |
| 13 | Who checks `Dikirim ke mana` for the other 32 apps? | Check the five demo apps and Silsilah before launch; the others honestly say `Belum kami periksa`. |
| 14 | May members delete their own WebSIAP account? Today only an admin can. | Yes, build a button; until then answer requests within a fixed time, and decide how long our own backups keep deleted accounts. |
| 15 | How long are WhatsApp help chats kept, and who can read them? | One phone, no cloud backup shared with others, and deletion after a fixed period. See question 7. |

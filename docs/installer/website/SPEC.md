# WebSIAP public website: understand, try, install

**Status:** the user allowed the build on 2026-12-24 (local commits only). Open questions use their recommendation until the user answers. The app pages, the app list, and the release notes (§3.2, §3.8, §3.9, §4.6) were asked for by the user on 2026-12-26. [Plan](./PLAN.md) · [Prototype](../prototypes/index.html) · [Handoff](../HANDOFF.md)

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
| `/aplikasi` | Every visible app (§3.8) | none | Catalog, tags, card pictures |
| `/aplikasi/<usecase>` | One app | `aplikasi-bimbel.html` | That app's release, page data, screenshots, release notes, WhatsApp settings |
| `/aplikasi/<usecase>/perubahan` | What changed per version (§3.9) | none | That app's release notes and version dates |
| `/kenapa-cloudflare` | Kenapa Cloudflare | `kenapa-cloudflare.html` | Static text, WhatsApp settings |
| `/data-anda` | Data Anda (§3.6) | `data-anda.html` | Static text, login mode, WhatsApp settings |
| `/panduan`, `/biaya`, `/tentang`, `/privasi`, `/ketentuan` | §3.4 | outline only | Static text; Tentang needs the owner's data |

All pages are server-rendered and work without JavaScript. They share one header, one footer and one stylesheet (`landing.css`, extended), applied by path in `src/project/head.tsx`. A footer link appears only once its page exists.

### 3.1 Beranda

In order:
1. **Hero.** `Aplikasi milik Anda sendiri, tanpa langganan bulanan.` / `Untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop.` The main action is the demos; the second is the steps. A line under them links to Kenapa Cloudflare.
2. **Demos**, only while a featured app has a demo address: those apps, in the admin's order, the ones without R2 first. On phones a row to swipe. Without any demo the section and the texts that say `coba demo` are left out. The phones in the hero appear only when a featured app has an `hp` screenshot.
3. **A short choice** (`#aplikasi`, where old links lead): at most 8 cards of §3.8, not repeating the demos. Featured apps first; the rest taken in turns from the pinned tags that are not technical, in the tags' order, apps without a payment method first. A technical app only when it is featured or nothing else is left. A full choice ends with a full row of four on a laptop: a card with a picture takes two places, so the last apps may be left out. Then `Lihat semua aplikasi (<number of visible apps>)` to `/aplikasi`.
4. **Privacy.** `Catatan keluarga sebaiknya tidak dititipkan ke orang yang tidak Anda kenal`, three kinds of data (health, money, documents), what a leak means, and what WebSIAP does differently, for a visitor who does not know us either. It names no app. It links to Data Anda and says that a weak password or a fault in an app can still open one owner's data.
5. **Kios** in one paragraph, linking to Kenapa Cloudflare, which now holds the comparison.
6. **Steps.** Signing in to WebSIAP (§3.5), Cloudflare account and its confirmation email, permission, address and install, the app's own admin; beside them the extra step for apps with files.
7. **WhatsApp help** (§4.3), four questions (who sees the data moved to Data Anda), closing action, footer.

`Tanpa kartu` means the offered release has no `r2Buckets` and fits the free Workers plan (`worker.freePlan`). Other apps on cards say `Perlu metode pembayaran`. Both are computed, never typed.

### 3.2 App page

In order:
1. **Top.** Name; one sentence (the tagline, else the first sentence of the description, at most 160 characters); the payment label; `Coba demo` (only with a demo address, opens in a new tab), `Pasang <app>` (the install link, through login when needed), and `Tanya lewat WhatsApp` while the help is on; the version in small text. Beside it on a laptop, and right after the buttons on a phone: the first screenshot. Without one, `Untuk siapa`; without that too, the app's icon with what is true of every app (runs in the owner's account, no subscription, opened in a browser).
2. **Benefits.** For whom (when a screenshot took its place above), what it does, the other screenshots, and `Tentang <app>`: the part of the description the top did not show, in short paragraphs.
3. **Yang baru** (§3.9), only when a version has notes.
4. **What it needs and costs** (computed from the release: accounts, R2, Workers size), **where its data is stored and sent** (§4.4), install, WhatsApp help naming the app.

A section without data is left out, so a page nobody filled in shows its first sentence, the icon box, the rest of the description, and the computed parts.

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

### 3.8 All apps

`/aplikasi` lists every visible app with an offered version. Featured first, then the admin's order and the title, as in the catalog. Apps whose first pinned tag is technical are a group of their own at the end, `Untuk yang paham teknis`; the others show no group headings, the categories are filters.

A card has the icon, the name, one sentence (summary, else the first sentence of the description, at most 110 characters), the payment label, and the card picture when there is one, else the first laptop screenshot. Never an empty frame.

Filters are query parameters, applied on the server, so the page needs no JavaScript and every result has an address to share. They combine:

| Parameter | Filter | Rule |
|---|---|---|
| `cari` | A search form | Every word must appear in the title, summary, tagline, description, or a tag's name; capitals do not matter; cut at 60 characters |
| `kategori` | A link per pinned tag that a visible app has, and `Semua` | The app has that tag, first or not. An unknown value is ignored |
| `kartu=tanpa` | A link that turns it on and off, only when some app needs a payment method | §3.1 `Tanpa kartu` |

The page says how many apps it shows. None found: `Belum ada aplikasi yang cocok.`, what to try, and a link to all apps. The canonical address has no query, so search engines keep one page. It is in the header, the footer, the breadcrumb of the app pages, and the sitemap.

### 3.9 What changed

From the release notes of §4.6. **A public page shows only a visible app, and only versions up to the offered one**: notes written ahead for a newer version stay with the admin until it is offered.

- **App page:** `Yang baru`: the newest version that has notes, its date, the first 4 lines, and a link to the history. Left out without notes.
- **`/aplikasi/<usecase>/perubahan`:** every version with notes, newest first: version, date, notes. Versions without notes are named in one line at the end, `Belum ada catatan untuk versi: …`. While no version has notes the address leads to the app page (302); a hidden or unknown app answers 404. It is linked from the app page and not in the sitemap.
- **Member, before an upgrade** (the sheet's Pembaruan and the installer's form): the notes of all versions after the one that runs, up to the offered one, newest first. A hidden app too: whoever runs it may upgrade.
- **Member, the app's sheet:** `Riwayat perubahan` opens the public history in a new tab, only when that page exists.
- **Dates:** release.json has none. The date is when the version's release.json arrived in our bucket (R2's `uploaded`), which the page says: the day the version became available here. A file uploaded again gets a later date than a newer version; such a date is left out.
- A line of notes that starts with `- ` is shown as a list item. Everything else is text, never HTML.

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

No new group field: the pinned tags already are the groups. To match the prototype an admin puts the right pinned tag first on each app (`developer` first on CMS, Feedback, Mailbox, Memokit and VaultKit). `/?tag=` and `/?kategori=` links open Beranda; visitors filter on `/aplikasi` (§3.8), members also in `/app/pasang`. This changes tags SPEC §4.3 and TC-06.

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

### 4.6 Release notes

Notes come from two places, and `shownNotes` (`contract.ts`) decides for every page, list, form, and MCP answer: **the admin's text for that version when it is not empty, else the text that came with the release, else none.** Clearing the admin's text brings the release's back.

- **The release:** a project writes `src/project/release-notes.md`, one `## <version>` section per version; `scripts/release.ts` puts the section of the released version in `release.json` as `notes: string | null`. A release is not trusted for shape: a missing `notes` (older releases), one that is not a string, or one over 2,000 characters counts as none (`parsePackageNotes`). It is plain text, escaped like the admin's.
- **The admin:** the table `installer_release_notes` (migration 0002: usecase, version, at most 2,000 characters). No migration was needed.

 In `/admin/rilis` the editor writes the notes of any version in the bucket, not only the offered one, marks the versions that have none in either place, and saves all changed ones together. Where only the release has a text, the editor shows it as `Catatan dari rilis, sedang dipakai`, with a button that copies it into the field. The list says how many versions of an app have none. `installer.listReleases` (MCP) and `GET /api/admin/releases` give both: `notes` (the admin's) and `packageNotes` (the releases').

## 5. Caching and metadata

- One call, `installerPublicState`, gives the visible apps, the tags, and the site facts. The isolate keeps it for 60 seconds (`landing/page.tsx`). A request with a session cookie always gets the live state, which then replaces the kept one: an admin sees a change at once, visitors within a minute. So no write has to clear it, whichever way it came in (form, MCP, settings).
- The session is asked for only when the request has a cookie. What was read from R2 keeps its own cache (`catalogReads`).
- `/aplikasi` and its filters read nothing more than `/`: the kept state and the kept releases. Filtering is a loop over a few dozen apps.
- An app page and its history also need that app's notes: `installerPublicNotes`, kept 60 seconds per app, asked only for an app in the kept state (an unknown address asks nothing). The object answers from memory; after it slept, one read of the notes table (about 200 rows with 6 notes for each of 33 apps).
- The notes inside the releases: a published `release.json` does not change, so each is read once and then kept in the isolate and in Cloudflare's cache for 30 days, by the file's etag (`readPackageNotes` in `releases.ts`). A file uploaded again has a new etag and is read again. An app page or history with 7 versions reads the bucket 9 times for that app when nothing is kept (1 list, 7 `release.json`, 1 size of the zip; 11 when the app follows the latest release, which checks its zip and checksum) and **0 times** when warm, also in a new isolate of the same data center. The refresh after 5 minutes costs 3 (or 5) as before. The first visit of an admin to `/admin/rilis` in a data center reads every version once: about 200 for 33 apps with 6 versions each, of the 1,000 a request may make and the 10 million free a month. One that fails is left out and read at the next visit.
- Version dates come with the listing of the bucket the catalog already made for apps that follow the latest release. It is now made for every refresh: one list per 1,000 files, at most every 5 minutes per data center. With 5 busy data centers that is about 43,000 a month of the 1 million free Class A operations.
- Pages send `Cache-Control: private, no-cache`, because the header depends on the session.
- **At 10,000 anonymous visits a day** (one page each): 10,000 Worker requests; 10,000 calls to the `Db` object for the public settings (starter middleware), at most 10,000 for the state, and at most 10,000 for notes, of 100,000 free. Apps, tags, and public settings come from the object's memory. The 15 site settings are single indexed reads: at most 150,000 rows if no isolate ever kept anything, 3% of the 5 million free, and far fewer in practice. No page scans a table per visit, and none writes.
- Screenshots: the URL names the file, so send `max-age=31536000, immutable`; answer from `caches.default` before touching the database or R2. Load all but the first picture lazily. A first visit to Beranda makes about 6 Worker requests (page and 5 pictures), so 10,000 new visitors a day use about 60,000 of 100,000 requests. **Past about 15,000 a day, move pictures to static assets, which are not counted.**

| Page | Title | Description |
|---|---|---|
| `/` | WebSIAP: aplikasi milik Anda sendiri, tanpa langganan bulanan | Aplikasi untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop. |
| `/aplikasi/<usecase>` | `<App>: <summary> \| WebSIAP` | The tagline, at most 160 characters |
| `/aplikasi` | Semua aplikasi \| WebSIAP | Daftar aplikasi untuk usaha, sekolah, masjid, komunitas, dan keluarga. Cari menurut kebutuhan, dan lihat mana yang bisa dipasang tanpa kartu. |
| `/aplikasi/<usecase>/perubahan` | `Yang baru di <App> \| WebSIAP` | Apa yang berubah di setiap versi `<App>`, dari yang terbaru. |
| `/kenapa-cloudflare` | Kenapa Cloudflare? \| WebSIAP | Kenapa aplikasi WebSIAP dipasang di akun Cloudflare milik Anda, apa untungnya, apa tanggung jawabnya, dan kapan WebSIAP tidak cocok. |
| `/data-anda` | Data Anda: di mana disimpan dan siapa yang bisa melihat \| WebSIAP | Di mana isi aplikasi Anda disimpan, apa yang dicatat WebSIAP, apa yang terbuka kalau WebSIAP bocor, dan cara mencabut izin atau menghapus semuanya. |
| §3.4 | `<Page> \| WebSIAP` | One sentence, written with the page |

Each page has one `h1`, a canonical address without query, and Open Graph title, description and picture. `/sitemap.xml` lists the static pages that exist, `/aplikasi`, and every visible app; `/robots.txt` keeps crawlers out of `/app`, `/admin` and `/api/` (but allows `/api/media/`) and names the sitemap. Copy both files' approach from `usecase/donations` (`sitemap.xml.tsx`, `robots.txt.tsx`, `page-head`). Cloudflare already serves its own `robots.txt` text on the domain: check after the deploy that both parts are there. The starter's renderer writes `<title>` from the site title: `setPageHead` (`src/project/page-head.ts`) gives this one request the page's title there, so `main` needs no slot.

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
8. **2026-12-26 (user):** the app page sells the app first; all apps have their own page; Beranda shows a short choice; visitors and members see what changed per version. Changed from the catalog by need on Beranda.
9. **2026-12-26 (proposed, not confirmed):** the filters are plain links and a form, without a script.
10. **2026-12-26 (proposed, not confirmed):** versions without notes are named in one line, not listed one by one.
11. **2026-12-26 (user):** release notes arrive with the release; what an admin writes wins (§4.6). Answers question 16, with a file of its own instead of `installer.json`.

## Acceptance

| ID | Check |
|---|---|
| `TC-01` | `/` contains the hero sentence with `akun Cloudflare gratis`, and none of the forbidden words of §1. |
| `TC-02` | An app that needs no payment method shows `Tanpa kartu` on `/` and its page; one with them never does. |
| `TC-03` | `/aplikasi` lists each visible app once, technical ones in their own group at the end; a hidden app is nowhere, whatever the filter. |
| `TC-04` | `Coba demo` is only in the HTML of an app with a demo address; without any demo no text invites to one. |
| `TC-05` | `/aplikasi/<usecase>` answers 200 with only release data, leaves out empty sections, and answers 404 for hidden and unknown apps. |
| `TC-06` | Each rule of §4.1 and §4.2 refuses bad input with its message; a member gets 403. |
| `TC-07` | With help off, or on with an empty number, no page contains `wa.me` or the help block; with both set, the link holds the `62` number and the app's title. |
| `TC-08` | An invalid number or empty message is refused with its message and changes nothing. |
| `TC-09` | A visit without a session cookie does not ask for the session, and a second visit does not ask for the catalog state. |
| `TC-10` | Every page has its own title, description and canonical; the sitemap lists exactly the existing static pages, `/aplikasi`, and visible apps. |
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
| `TC-29` | The app page with everything filled in has the first screenshot beside the title and not again below, benefits before needs, cost and data, and the WhatsApp link in the top part while help is on. |
| `TC-30` | An app with nothing but a long description shows its first sentence at the top and the rest below, neither twice; no part is empty. |
| `TC-31` | `/aplikasi` finds by title, summary, description and tag name, combines its three filters, keeps them in every filter link, ignores an unknown category, and says so kindly when nothing fits. |
| `TC-32` | Beranda shows at most 8 apps, featured first, then spread over the categories, and the button has the number of visible apps. |
| `TC-33` | The app page and the history show notes only up to the offered version, newest first; notes of a newer version or a hidden app are in no public answer; offering the newer version shows them. |
| `TC-34` | Without notes there is no `Yang baru`, and the history address leads to the app page. |
| `TC-35` | A member who upgrades sees the notes of every version after the running one up to the offered one, a hidden app's too, and none above it. |
| `TC-36` | An admin saves notes for an old version; a member gets 403. The editor marks versions without notes. |
| `TC-37` | A version whose file is newer than that of a later version has no date. |
| `TC-38` | Browser check at 360 and 1280 px of `/`, `/aplikasi` with filters and without JavaScript, a filled and an unfilled app page, the history, the upgrade form, and the admin's notes. |
| `TC-39` | A version shows the admin's text, else the release's, else none, on the app page, the history, the offer, the upgrade, and in the catalog; clearing the admin's text brings the release's back. An old release and a wrong shape count as none. A warm visit reads nothing from the bucket. |

Where they are proven: `TC-01` to `TC-05`, `TC-07`, `TC-09`, `TC-10`, `TC-16` to `TC-20`, `TC-23`, `TC-29` to `TC-34` in `website.test.ts`; `TC-35` to `TC-37` in `releases.test.ts`; `TC-39` in `package-notes.test.ts`; `TC-24` to `TC-28` in `account.test.ts`; `TC-06`, `TC-08`, `TC-11`, `TC-12`, `TC-21` in `app-pages.test.ts`.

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
| 16 | Where do release notes come from in future? | Answered by the user on 2026-12-26: from the release, see decision 11. |

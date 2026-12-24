# WebSIAP public website: understand, try, install

**Status:** draft (2026-12-24), waiting for the user's review. [Prototype](../prototypes/index.html) · [Handoff](../HANDOFF.md)

The prototype is in Indonesian and shows the intent; this file wins where they differ. Nothing here is built. It replaces the landing page of [ui-ux](../ui-ux/SPEC.md) and changes [tags](../tags/SPEC.md) §4.3 (see §4.1) once approved. The member area follows [member-ux](../member-ux/SPEC.md) and does not change.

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
| `/panduan`, `/biaya`, `/tentang`, `/privasi`, `/ketentuan` | §3.4 | outline only | Static text; Tentang needs the owner's data |

All pages are server-rendered and work without JavaScript. They share one header, one footer and one stylesheet (`landing.css`, extended), applied by path in `src/project/head.tsx`. A footer link appears only once its page exists.

### 3.1 Beranda

In order:
1. **Hero.** `Aplikasi milik Anda sendiri, tanpa langganan bulanan.` / `Untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop.` The main action is the demos; the second is the steps. A line under them links to Kenapa Cloudflare.
2. **Demos.** Featured apps with a demo address, in the admin's order; those without R2 first. On phones a row to swipe. While no app has a demo, this section shows the featured apps with `Lihat <app>` only, and the texts that say `coba demo` are left out.
3. **Catalog by need.** One group per pinned tag, one row per app (name, one line, `Tanpa kartu`). An app is listed once, under its first pinned tag. Groups of a technical tag are folded at the end under `Untuk yang paham teknis`. Apps without a pinned tag go in a last group `Lainnya`. A checkbox (CSS only) hides apps that need R2 and groups that become empty.
4. **Kios** comparison, linking to Kenapa Cloudflare.
5. **Steps.** Signing in to WebSIAP (§3.5), Cloudflare account and its confirmation email, permission, address and install, the app's own admin; beside them the extra step for apps with files.
6. **WhatsApp help** (§4.3), five questions, closing action, footer.

`Tanpa kartu` means `r2Buckets` of the offered release is empty. Other apps on the demo cards say `Perlu metode pembayaran`. Both are computed, never typed.

### 3.2 App page

Name, tagline, labels, version; `Coba demo` (only with a demo address, opens in a new tab), `Pasang <app>` (today's install link, through login when needed); for whom; screenshots with captions; what it does; what it needs and costs (computed from the release: accounts, R2, Workers size); install; WhatsApp help naming the app. A section without data is left out, so an app with nothing filled in still has a correct page from its description and release.

### 3.3 Kenapa Cloudflare

What it is; the benefits; what the owner is responsible for (password, backups, updates, allowance); when Cloudflare asks for money; when WebSIAP does not suit somebody; WhatsApp help.

Facts, read from Cloudflare's documentation on 2026-12-24; check again before publishing:
- Workers Free allows 100,000 requests a day. SQLite Durable Objects allow 5 million rows read and 100,000 written a day, **per account**, so all apps of one account share them. Past a row limit, the account's objects cannot start until 00:00 UTC (07.00 WIB). [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- R2 includes 10 GB-month, 1 million Class A and 10 million Class B operations a month; more is billed. Enabling it goes through a checkout. [Pricing](https://developers.cloudflare.com/r2/pricing/) · [Start](https://developers.cloudflare.com/r2/get-started/) That the checkout wants a payment method is what this project has seen (`R2_NOTICE`); the page does not say it.
- The pages link to the prices and never copy them: R2's storage price changes on 2027-01-01.

### 3.4 Outlines

- **Panduan:** steps with pictures for the Cloudflare account, connecting, installing, enabling file storage, first admin, backup, update, moving to an own domain; what to do when a step fails.
- **Biaya:** what WebSIAP charges (nothing now); the free allowance in everyday words; when it stops and when it bills; how to watch use (`Pemakaian & kuota`); links to official prices.
- **Tentang & Kontak:** who makes WebSIAP and why, contact, hours, relation to Cloudflare (none).
- **Privasi:** what WebSIAP stores (the account data below, installations with account, name, version and address, encrypted synced tokens), what passes through but is not stored, who processes it, how long, how to delete it, and what happens to a WhatsApp chat. The account data follows `auth.loginMode`. `google-only`: the Google account ID, email address, name and profile picture address that Google sends at sign-in, the username made from the email address, and no member password. `password`: username and hashed password, plus the Google data for whoever signs in with Google while that is on. If the mode ever changed, the page names both, because older accounts keep their data.
- **Ketentuan:** what each side is responsible for, limits of the free help, no uptime promise, each app's license, changes to the terms.

### 3.5 Signing in

Production signs members in with Google only (checked 2026-12-24); the prototype shows that case. The texts follow the public settings `auth.loginMode` and `auth.publicSignup`, which every page already has:

| Mode | Header, signed out | Step 1 on Beranda | Account line on an app page |
|---|---|---|---|
| `google-only` | One button `Masuk` to `/login`; no `Daftar`, since `/signup` only redirects there | `Masuk ke WebSIAP dengan Google`: the account is made at the first sign-in, without a new password | `Akun Google` |
| `password` | `Masuk` and `Daftar` (`/signup`) | `Daftar di WebSIAP`: a username and password | `Akun WebSIAP` |

- The line above the steps names the same accounts. A signed-in visitor sees `Aplikasi saya` in both modes.
- With `auth.publicSignup` off, there is no `Daftar`, and step 1 says `Pendaftaran akun baru sedang ditutup.`

## 4. Data and admin

### 4.1 App page data

Migration `installer_0008_app_pages` (append only) adds to `installer_apps`:

| Column | Form label | Rule and message |
|---|---|---|
| `summary` | Ringkasan satu baris | at most 80 characters. `Ringkasan maksimal 80 karakter.` Empty: the description, cut |
| `tagline` | Kalimat pembuka | at most 160. `Kalimat pembuka maksimal 160 karakter.` Empty: the description |
| `audience` | Untuk siapa | one per line, at most 6 of 100 characters. `Isi paling banyak 6 baris, masing-masing 100 karakter.` |
| `features` | Yang bisa dilakukan | one per line, at most 12 of 120. `Isi paling banyak 12 baris, masing-masing 120 karakter.` |
| `demo_url` | Alamat demo | empty or `https://`, at most 200, no user name or password in it. `Alamat demo harus diawali https://.` |

and to `installer_tags`: `technical` (`Kelompok teknis`, off by default; on for `developer`).

No new group field: the pinned tags already are the groups. To match the prototype an admin puts the right pinned tag first on each app (`developer` first on CMS, Feedback, Mailbox, Memokit and VaultKit). `/?tag=` and `?kategori=` links open the full page; filtering by tag stays in `/app/pasang`. This changes tags SPEC §4.3 and TC-06.

### 4.2 Screenshots

New table `installer_screenshots`: `id`, `usecase`, `key`, `caption` (1 to 80 characters, also the alternative text), `kind` (`hp` or `laptop`), `sort`. At most 8 per app: `Maksimal 8 tangkapan layar per aplikasi.` Missing caption: `Isi keterangan gambar.` Files follow today's upload (PNG, JPEG, WebP, 2 MB, under `_media/`). The existing single screenshot stays as the card picture; without one the card shows the icon. Upload WebP at most 1200 px wide; the form says so.

### 4.3 WhatsApp help

A section `Bantuan WhatsApp` in `src/features/installer/settings.ts`, so the starter's `/admin/settings` draws the form (prototype `admin-bantuan.html`). All three are `public` settings.

| Setting | Label | Rule |
|---|---|---|
| `installer.whatsappOn` | Tampilkan bantuan WhatsApp | off by default; the section's `toggle` |
| `installer.whatsappNumber` | Nomor WhatsApp | empty, or an Indonesian mobile number as `08…`, `+62…` or `62…`; else `Nomor WhatsApp tidak valid. Contoh: 0812-3456-7890.` |
| `installer.whatsappMessage` | Pesan pembuka | 1 to 300 characters (`Isi pesan pembuka.`), default `Halo WebSIAP, saya ingin bertanya tentang {aplikasi}.` |

- Shown only when on **and** the number is valid. Otherwise no button, link or block about WhatsApp help is in the HTML of any page. (An app's own feature list may still name WhatsApp.)
- A link is `https://wa.me/<62…>?text=<message>`. `{aplikasi}` becomes the app's title, or `aplikasi WebSIAP` on other pages. Nothing else about the visitor is sent, and no WhatsApp script is loaded.
- The text says `sementara ini gratis`, and that WebSIAP never asks for a password or login code. That is a rule for whoever answers, too.

## 5. Caching and metadata

**Today** each visit to `/` makes three calls to the `Db` object: public settings (starter middleware), session, catalog. At the free 100,000 object requests a day that ends near 33,000 visits.

- Ask for the session only when the request has a session cookie. Keep the catalog's database state in the isolate for 60 seconds and drop it on an admin write in the same isolate; the R2 reads keep their existing cache (`catalogReads`). An admin's change therefore shows within a minute.
- WhatsApp settings come with the public settings, read on every page, so turning help off works on the next visit.
- An anonymous visit then costs one page request and one object call, with no SQLite rows once warm.
- Pages send `Cache-Control: private, no-cache`, because the header depends on the session.
- Screenshots: the URL names the file, so send `max-age=31536000, immutable`; answer from `caches.default` before touching the database or R2. Load all but the first picture lazily. A first visit to Beranda makes about 6 Worker requests (page and 5 pictures), so 10,000 new visitors a day use about 60,000 of 100,000 requests. **Past about 15,000 a day, move pictures to static assets, which are not counted.**

| Page | Title | Description |
|---|---|---|
| `/` | WebSIAP: aplikasi milik Anda sendiri, tanpa langganan bulanan | Aplikasi untuk usaha kecil, sekolah, masjid, dan keluarga. Dipasang sekali di akun Cloudflare gratis milik Anda, lalu dibuka dari HP atau laptop. |
| `/aplikasi/<usecase>` | `<App>: <summary> \| WebSIAP` | The tagline, at most 160 characters |
| `/kenapa-cloudflare` | Kenapa Cloudflare? \| WebSIAP | Kenapa aplikasi WebSIAP dipasang di akun Cloudflare milik Anda, apa untungnya, apa tanggung jawabnya, dan kapan WebSIAP tidak cocok. |
| §3.4 | `<Page> \| WebSIAP` | One sentence, written with the page |

Each page has one `h1`, a canonical address without query, and Open Graph title, description and picture. `/sitemap.xml` lists the static pages that exist and every visible app; `/robots.txt` keeps crawlers out of `/app`, `/admin` and `/api/` (but allows `/api/media/`) and names the sitemap. Copy both files' approach from `usecase/donations` (`sitemap.xml.tsx`, `robots.txt.tsx`, `page-head`). Cloudflare already serves its own `robots.txt` text on the domain: check after the deploy that both parts are there. The starter's renderer writes `<title>` from the site title, so a title per page may need a slot on `main` first; see how Donasi solved it before adding one.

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

## Acceptance

| ID | Check |
|---|---|
| `TC-01` | `/` contains the hero sentence with `akun Cloudflare gratis`, and none of the forbidden words of §1. |
| `TC-02` | An app without `r2Buckets` shows `Tanpa kartu` on `/` and its page; one with them never does. |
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
| `TC-14` | Browser check: at 360 px Beranda is less than half of today's height (about 26,000 px; the prototype is about 9,700). |
| `TC-15` | Before launch: somebody who does not know Cloudflare reads Beranda and can say in their own words where the data is, what it costs, and what they must do. |
| `TC-16` | With `auth.loginMode` `google-only`, `/` has no link to `/signup`, no `Daftar` button and no text asking for a username or password for WebSIAP; app pages name `Akun Google`; `/privasi` names the Google data. With `password`, `/` has `Daftar` and the username step. With signup off, neither mode invites to register. |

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

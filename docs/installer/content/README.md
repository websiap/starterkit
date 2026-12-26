# Drafts for the app pages

Texts, screenshots, and release notes for websiap.my.id. **Nothing here is read by the app**, and nothing here is on the live site until an admin enters it, with the script below or by hand.

| File | Holds |
|---|---|
| `bimbel.md` | the whole page of Bimbel, checked against tag `bimbel/v0.5.0`, and notes for its six versions |
| `bimbel/*.webp` | its screenshots, in the order to upload them |
| `vaultkit.md` | the whole page of VaultKit, checked against tag `vaultkit/v0.6.0`, and notes for its seven versions |
| `vaultkit/*.webp` | its screenshots, in the order to upload them |
| `vaultkit/contoh-isi.json` | invented vault contents, for new screenshots only: never uploaded to the installer |
| `resto.md`, `resto/*.webp` | the whole page, checked against tag `resto/v0.3.1`, notes for its four versions, and its screenshots |
| `contoh.mjs`, `resto/contoh-isi.mjs` | scripts that fill a throwaway copy of an app with invented data, for new screenshots: local addresses only |
| `school-payment.md`, `school-payment/*.webp` | the whole page, checked against tag `school-payment/v0.8.1`, notes for its eleven versions, and its screenshots |
| `school-payment/contoh-isi.mjs`, `school-payment/contoh-bukti.png` | finishes the example data of the app (`bun run seed`) for the screenshots; the proof of transfer is a drawing |
| `lms.md`, `lms/*.webp` | the whole page, checked against tag `lms/v0.3.2`, notes for its eleven versions, and its screenshots |
| `lms/contoh-isi.mjs`, `lms/contoh-video.html` | invented courses with drawn covers, and the drawing shown in the place of YouTube's player in the screenshots |
| `silsilah.md`, `silsilah/*.webp` | the whole page, checked against tag `silsilah/v0.2.1`, notes for its four versions, and its screenshots |
| `silsilah/contoh-isi.mjs`, `silsilah/contoh-foto-*.jpg` | an invented family with drawn portraits, for new screenshots |
| `sebarayat.md`, `sebarayat/*.webp` | the whole page, checked against tag `sebarayat/v0.1.4`, notes for its five versions, and its screenshots |
| `sebarayat/contoh-isi.mjs` | stores the app's own list of chosen verses for the screenshot of the admin's page; no verse is typed |
| `mizwala.md`, `mizwala/*.webp` | the whole page, checked against tag `mizwala/v0.4.0`, notes for its five versions, and its screenshots (the TV ones are 1200x675) |
| `mizwala/contoh-isi.mjs`, `mizwala/contoh-gambar.jpg` | an invented mosque with a drawn picture, for new screenshots |
| `absensi.md`, `absensi/*.webp` | the whole page, checked against tag `absensi/v0.4.0`, notes for its four versions, and its screenshots |
| `absensi/contoh-isi.mjs`, `absensi/contoh-wajah-*.jpg` | finishes the example data of the app (`bun run seed`) for the screenshots; the faces are drawings |
| `bukuwarga.md`, `bukuwarga/*.webp` | the whole page, checked against tag `bukuwarga/v0.1.0`, the note for its only version, and its screenshots |
| `bukuwarga/contoh-isi.mjs`, `bukuwarga/contoh-bukti-*.png` | an invented RT with half a year of dues, for new screenshots; the proofs of transfer are drawings |
| `donations.md`, `donations/*.webp` | the whole page of RuangDerma, checked against tag `donations/v0.2.3`, notes for its five versions, and its screenshots |
| `donations/contoh-isi.mjs`, `donations/contoh-sampul-*.jpg`, `donations/contoh-bukti.png` | an invented foundation with drawn covers, for new screenshots (the app's own `bun run seed` names real banks) |
| `shopkit.md`, `shopkit/*.webp` | the whole page, checked against tag `shopkit/v0.1.1`, notes for its two versions, and its screenshots |
| `shopkit/contoh-isi.mjs`, `shopkit/contoh-produk-*.jpg`, `shopkit/contoh-bukti.png` | an invented shop with drawn products and invented regions, for new screenshots |
| `pintaslink.md`, `pintaslink/*.webp` | the whole page, checked against tag `pintaslink/v0.1.2`, notes for its three versions, and its screenshots |
| `pintaslink/contoh-isi.mjs` | invented links with a month of invented visits, for new screenshots |
| `event.md`, `event/*.webp` | the whole page of GelarEvent (formerly Acara), checked against tag `event/v0.3.3`, notes for its seven versions, and its screenshots |
| `event/contoh-isi.mjs`, `event/contoh-sampul-*.jpg` | an invented community with drawn covers, for new screenshots (the app's own `bun run seed:demo` stops, because its event dates have passed) |
| `kioslink.md`, `kioslink/*.webp` | the whole page, checked against tag `kioslink/v0.2.0`, notes for its two versions, and its screenshots |
| `kioslink/contoh-isi.mjs`, `kioslink/contoh-*.jpg` | an invented seller of digital goods with drawn pictures and four weeks of orders, for new screenshots |
| `keepit.md`, `keepit/*.webp` | the whole page, checked against tag `keepit/v0.3.0`, notes for its four versions, and its screenshots |
| `keepit/contoh-isi.mjs`, `keepit/contoh-foto.jpg` | invented bookmarks at addresses that do not exist, and a drawn picture, for new screenshots |
| `ruangtim.md`, `ruangtim/*.webp` | the whole page, checked against tag `ruangtim/v0.6.6`, notes for its twelve versions, and its screenshots |
| `ruangtim/contoh-isi.mjs` | the app's own sample company with invented names, for new screenshots |
| `posjaga.md`, `posjaga/*.webp` | the whole page, checked against tag `posjaga/v0.2.1`, notes for its three versions, and its screenshots |
| `posjaga/contoh-isi.mjs`, `posjaga/contoh-foto.jpg`, `posjaga/contoh-suara.webm` | invented guards, guests, and incidents, a drawn picture, and a tone, for new screenshots |
| the 15 other `<app>.md` | only the summary so far, with the tag it was checked against |

Read a draft before entering it. A text describes one version: when a newer version is offered, check "Dikirim ke mana" and the screenshots again.

## Entering a draft with the script

```sh
bun scripts/enter-draft.ts bimbel --url https://websiap.my.id
bun scripts/enter-draft.ts resto absensi lms --url https://websiap.my.id   # several apps
bun scripts/enter-draft.ts --semua --url https://websiap.my.id             # every draft in this folder
```

Without `--url` it goes to the local dev server (`http://localhost:5173`; add `--url http://localhost:<port>` for another port). It checks every chosen draft, asks for the admin username and password (not shown, not stored), lists what will change, and saves only after you type `ya`: one sign-in and one `ya` for all apps. It signs out at the end.

- It changes only what the draft holds. Tags, icon, featured, shown or hidden, the offered version, and the demo address of a draft without one stay as they are. A text an admin wrote is listed as a replacement (`old -> new`, or `DIGANTI`).
- Running it again changes nothing, or continues after a failure. A picture counts as entered when its content, or its caption and kind, is already there: to replace a picture, delete the old one at `/admin/rilis` first.
- With several apps it saves one app after the other. Before each it checks that nobody changed that app since the list was shown. At the first failure, or Ctrl-C, it stops and tells what is saved and what is not.
- An app that has no release at the site is listed and skipped.
- It never deletes a picture. Pictures the draft does not have are listed and stay, and the first one on the page stays the large one.
- Notes for a version the installer does not have are listed and skipped. A note the site already shows, because it came with the release, is not entered again.

What the script reads: a text in the fenced block under its `##` heading (the field's name at `/admin/rilis`, or a version), one item per line for the two lists, the first table and the line "Diperiksa pada versi" under *Dikirim ke mana*, and the table under *Tangkapan layar*. A fenced block under any other heading stops it, so a misspelled heading is not lost.

## Entering a draft by hand

1. Sign in as an admin, open `/admin/rilis`, and choose the app. Everything below is in the sheet that opens.
2. **Catatan rilis**: choose a version in the list, paste its text, then choose the next one. A version that shows "Catatan dari rilis" needs nothing, unless you want another text: yours replaces it, and clearing yours brings it back. One save stores them all. Visitors see a note only for the offered version and older ones, so notes for a newer version can wait there.
3. **Halaman aplikasi**: copy each text into the field with the same name. *Untuk siapa* and *Yang bisa dilakukan* take one item per line.
4. **Dikirim ke mana**: add one row per service, choose *Kapan*, tick **Sudah diperiksa, tidak ada layanan lain**, and set **Diperiksa pada versi** to the version in the draft. Without the tick the page says the list is not finished.
5. Save. Then upload the screenshots one by one, in the order of their numbers, with the caption and kind (HP or Laptop) from the draft. The first one is the large picture at the top of the page.
6. Open the page with **Lihat halamannya**. For visitors who are not signed in, a change can take about a minute to appear on the app's page and five minutes in the lists.

## Limits

Enforced by `src/features/installer/contract.ts` (`PAGE_LIMITS`, `APP_LIMITS`).

| Field | Limit |
|---|---|
| Ringkasan satu baris | 80 characters |
| Kalimat pembuka | 160 characters |
| Untuk siapa | 6 lines of 100 characters |
| Yang bisa dilakukan | 12 lines of 120 characters |
| Dikirim ke mana | 12 rows: service 60, data 160 characters |
| Screenshots | 8 per app, 2 MB each, PNG, JPEG, or WebP; caption 80 characters |
| Catatan rilis | 2,000 characters per version; a line that starts with `- ` becomes a list item |

## Writing the next one

- Say what a user notices, in words a shop owner or a teacher uses. No commit names, no technical words.
- Say what must be done **before** upgrading first.
- Leave out what cannot be proved from the tag: no numbers of users, no testimonials, no demo that does not exist.
- Take screenshots from the released tag with its example data, never from a real installation.

## Taking screenshots again

1. Put the tag in a throwaway folder (`git archive resto/v0.3.1 | tar xf - -C <folder>`), run `bun install --frozen-lockfile` and `bun run dev --port 5181 --strictPort` there. It has its own empty data. Never use an app's own worktree or a real installation.
2. Fill it: `bun docs/installer/content/<app>/contoh-isi.mjs http://localhost:5181`. The script makes the local admin account, and refuses a database that already has contents and any address that is not local.
3. Laptop pictures are 1200×750; phone pictures are 390×780 at 1.5 times the size (585×1170). WebP, Indonesian browser, light colors. Move the mouse off the menus and rows before a picture: what is under it lights up like a second chosen item.

## Example contents for VaultKit

VaultKit encrypts in the browser, so a script on the server cannot fill a vault. `vaultkit/contoh-isi.json` is an unencrypted Bitwarden export with 28 items in 5 folders. To take new screenshots: run a throwaway copy of the tag with its own data, make an account with an `example.com` address, turn the vault on, and choose the file at **Impor data**.

Every value in it is invented: `example.com` and `.test` addresses, random passwords that open nothing, the public test numbers for cards, and zeros for other numbers. Keep it so: never put a real account, name, or key in it.

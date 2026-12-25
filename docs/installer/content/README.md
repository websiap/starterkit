# Drafts for the app pages

Texts, screenshots, and release notes to put on websiap.my.id by hand. **Nothing here is read by the app**, and nothing here is on the live site until an admin enters it.

| File | Holds |
|---|---|
| `bimbel.md` | the whole page of Bimbel, checked against tag `bimbel/v0.5.0`, and notes for its six versions |
| `bimbel/*.webp` | its screenshots, in the order to upload them |
| `vaultkit.md` | notes for the seven versions of VaultKit |

Read a draft before entering it. A text describes one version: when a newer version is offered, check "Dikirim ke mana" and the screenshots again.

## Entering a draft

1. Sign in as an admin, open `/admin/rilis`, and choose the app. Everything below is in the sheet that opens.
2. **Catatan rilis**: choose a version in the list, paste its text, then choose the next one. One save stores them all. Visitors see a note only for the offered version and older ones, so notes for a newer version can wait there.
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

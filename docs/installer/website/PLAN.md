# Public website plan

**Status:** all five steps done and reviewed up to step 4. Live since 2026-12-24. Section 6 is pushed and deployed by the user on 2026-12-26 (`f67d49df93`), and both drafts were entered by the user the same day; VaultKit's page texts and pictures, written later, are not entered yet. Left: `TC-15` and `TC-22`, and the list in the handoff. [Spec](./SPEC.md) · [Handoff](../HANDOFF.md)

The user allowed the build on 2026-12-24: local commits only, one per step. No push, tag, release, or deploy. Everything is in the plugin `src/features/installer/` and `src/project/`. Demos (SPEC §6) and serving the apps' font ourselves (question 11) need their own approval and are not here.

## 1. Data and admin

- [x] Migration `installer_0008_app_pages`: columns of the app page, `technical` on tags, `installer_screenshots`.
- [x] `PUT /api/admin/releases/:usecase` takes `page`, one message per rule; left out, it keeps what is saved.
- [x] Pictures: `/api/admin/releases/:usecase/screenshots`, served by name at `/api/media/:usecase/:file` from Cloudflare's cache.
- [x] Settings (`settings.ts`) and what pages may show of them (`site.ts`).
- [x] Forms in `/admin/rilis` and `/admin/tag`; settings in `/admin/settings`.

Exit: an admin fills everything in; nothing on the public pages changes yet. **Stop for the review of the migration.**
Tests: `TC-06`, `TC-08`, `TC-11`, `TC-12`, `TC-21`; the settings half of `TC-07`.

## 2. Public pages

- [x] The catalog state and site facts in one call (`installerPublicState`), kept 60 seconds in the isolate; no session question without a cookie.
- [x] Shared header, footer, and stylesheet; Beranda, app pages, Kenapa Cloudflare, Data Anda, Panduan, Biaya; Tentang, Privasi, and Ketentuan only while their settings are filled in, their links too.
- [x] Title, description, canonical, Open Graph, sitemap, robots. Look at `usecase/donations` first.
- [x] Check every claim of SPEC §3.6 against the code again. Rows read and requests at 10,000 visits a day, in SPEC §5.

Exit: every page is right with no picture and no setting filled in.
Tests: `TC-01` to `TC-05`, `TC-07`, `TC-09`, `TC-10`, `TC-17` to `TC-20`.

## 3. Signing in and the first steps

- [x] Texts follow `auth.loginMode` and `auth.publicSignup` (SPEC §3.5). The permission step stays true for a member who must use a token.
- [x] The way from an app page through sign-in to the installer, with as few steps and hard words as the code allows.

Exit: a new visitor gets from an app page to its install form in each mode.
Tests: `TC-16`, `TC-23`.

## 4. Hapus akun saya

- [x] SPEC first: what is deleted, what stays, how it is confirmed under Google sign-in, the last admin, records that name the member.
- [x] Server rule, route, and screen; Data Anda and Privasi say the same.

Exit: a member deletes only their own account, and nothing that referred to it breaks. **Stop for review.**
Tests: `TC-24` to `TC-28`.

## 5. Browser check

- [x] 360 and 1280 px, keyboard, reduced motion, JavaScript off; compare with the prototype.
- [x] A database from before 0008 with members and installations still works.

Tests: `TC-13`, `TC-14`. `TC-15` and `TC-22` need people and a real Cloudflare account: before launch, with the user.

## 6. App pages that sell, a page with all apps, and what changed

Asked for by the user on 2026-12-26. Local commits, one per part. No migration. Pushed and deployed by the user the same day.

- [x] App page (SPEC §3.2). Tests: `TC-29`, `TC-30`.
- [x] `/aplikasi` (SPEC §3.8). Tests: `TC-03`, `TC-31`.
- [x] Short choice on Beranda (SPEC §3.1). Tests: `TC-32`.
- [x] Release notes: public, member, admin (SPEC §3.9, §4.6). Tests: `TC-33` to `TC-37`.
- [x] Drafts for Bimbel and VaultKit in `docs/installer/content/`, and `scripts/enter-draft.ts` to enter them. Tests: `draft.test.ts`.
- [x] The user enters both drafts on the live site (2026-12-26: Bimbel's page and notes, VaultKit's notes).
- [x] VaultKit's page: texts, data sent, and pictures in `docs/installer/content/vaultkit.md`.
- [ ] The user enters VaultKit's page on the live site.
- [x] A one-line summary for the 31 other apps, and `scripts/enter-draft.ts` for several apps at once.
- [ ] The user enters the summaries on the live site.
- [x] Whole drafts, one commit each: resto, school-payment, lms, silsilah, sebarayat, mizwala, absensi.
- [x] Browser check: `TC-38`.
- [x] Notes that arrive with the release (SPEC §4.6, `TC-39`): the installer reads them. The starter's half (`scripts/release.ts`) is made on `main`.

## Progress log

- 2026-12-24: step 1. Checked with the test suite and in a browser at 360 and 1280 px, on a throwaway copy with its own data.
- 2026-12-24: step 1 reviewed; migration 0008 is accepted and frozen. A later column needs a new migration.
- 2026-12-24: step 2. Pages checked in a browser at 360 and 1280 px without pictures, settings, or demos. Every claim of SPEC §3.6 read again in the code; Cloudflare now documents where to revoke a permission.
- 2026-12-24: step 3. Walked in a browser at 360 and 1280 px, from an app page through the login page to the form, with a password account. Not tried: a real Google sign-in and a real Cloudflare connection.
- 2026-12-24: step 4. No migration. Walked in a browser at 360 and 1280 px with password accounts. Not tried: a real Google sign-in on the way, and a real withdrawal at Cloudflare; its address answers, and refuses an unknown client.
- 2026-12-24: step 4 reviewed, no faults.
- 2026-12-24: step 5. 12 public, 10 member and 4 admin pages at 360 and 1280 px, with no pictures or settings: no overflow, page errors, failed requests or running animations under reduced motion; on the public and member pages Tab reaches every control and shows where it is. Without JavaScript the catalog, its folded group and every page work up to the login page, which asks for JavaScript. Beranda is about 8,300 px high at 360 (`TC-14`). A database filled by the code before 0008 (members, a Google account, installations, a vault, tags, a hidden app) kept every row unchanged. A Google account whose ten minutes passed with the page open got the Google sign-in and was not deleted.
- 2026-12-26: section 6, local commits, no migration. Checked at 360 and 1280 px with production's catalog, stub files in the local bucket, and the Bimbel draft filled in: `/`, `/aplikasi` with filters and without JavaScript, a filled and an unfilled app page, the history, the notes in `/admin/rilis`, the WhatsApp link on: no overflow and no page errors. The upgrade form ran with the site's real notes, but its Cloudflare answers, the installation, and the file were faked in the browser. Not tried: a real upgrade, and the dates of production's files.
- 2026-12-26: `scripts/enter-draft.ts`. Tried in a terminal against a throwaway copy with its own data: a first run over an admin's own choices, a second run without changes, a wrong password, a refusal, Ctrl-C and a failure halfway and the run after it, and the resulting pages at 360 and 1280 px. Not tried: the live site.
- 2026-12-26: the draft of VaultKit's page, from tag `vaultkit/v0.6.0` with an invented vault imported through its own page. Entered into a throwaway installer twice; the second run changed nothing. Checked at 360 and 1280 px.
- 2026-12-26: summaries for 31 apps, each checked against the app's latest tag. The script takes several apps or `--semua`; tried in a terminal against a throwaway installer with all 33 apps: a refusal, a failure and Ctrl-C halfway, an app somebody else changed during the run, all drafts at once, and a second run without changes.
- 2026-12-26: notes from the release, no migration. Checked at 360 and 1280 px on a throwaway copy with made packages (one with HTML in its text, one under an admin's text, one of a wrong shape): the history, the upgrade form (its Cloudflare answers and the installation faked in the browser), `/admin/rilis`. Not tried: a package built by the starter's new release script.

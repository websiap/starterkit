# InfaqLink handoff

## Where the work stands (2027-01-01)

- Branch `usecase/infaqlink` of the starter's repository, worktree `../websiap-starterkit-infaqlink`.
- Latest released tag: `infaqlink/v0.1.3` (commit `697bd65e2ed006d224e8b37e2dd52f3b4daf5452`).
- Goal: prepare release 0.1.4 (local commits only, not pushed, not tagged), serving Amiri fonts directly from the app and carrying starter `main` changes through `8486c30469`.
- Changed for 0.1.4:
  - Added Amiri 400 and 700 woff2 subsets (arabic and latin) and `OFL.txt` under `src/features/infaqlink/site/fonts/`, declared `@font-face` rules with `font-display: swap` and Google's exact `unicode-range` in `src/features/infaqlink/site/infaq.css`, and removed the Google Fonts `<link>` tags from `src/features/infaqlink/site/page.tsx`.
  - Added `src/features/infaqlink/fonts.test.ts` verifying public page HTML does not reference `fonts.googleapis.com` or `fonts.gstatic.com`.
  - Added the `## 0.1.4` section in `src/project/release-notes.md` (no new migrations since 0.1.3).

## Next

1. Review the `## 0.1.4` release notes and push `usecase/infaqlink`.
2. Release 0.1.4 (skill `websiap-release`): build and verify `release.json` in the ZIP, then tag `infaqlink/v0.1.4`. The version lives only in the tag.
3. Update the installer's page draft (`docs/installer/content/infaqlink.md` on `usecase/installer`) if needed.

## What exists

- One plugin, `src/features/infaqlink/`. [SPEC](SPEC.md) has the rules, [PLAN](PLAN.md) the history. Tests include `fonts.test.ts` (no Google Fonts in public HTML), `audit.test.ts` (display name / disambiguation), and `upgrade.test.ts` (0.1.1 → 0.1.2 upgrade, `mcp_0004_token_names`).
- Self-hosted fonts live in `src/features/infaqlink/site/fonts/` (Amiri 400 & 700, arabic and latin woff2, with `OFL.txt`). Static assets default to `Cache-Control: public, max-age=0, must-revalidate` unless `_headers` is added on the starter.
- `public/dakwah-*` and `public/infaqlink-logo.png` belong to installs from before 0.1.1: do not delete them. `public/favicon.ico` is gone on purpose (a route answers it); on a merge conflict keep it deleted.

## Good to know

- Dev server: `bun run dev --host 127.0.0.1 --port 5182 --strictPort`. Local account `admin` / `Password123!@#`.
- Upgrading from 0.1.3 to 0.1.4 adds no migrations. After updating to 0.1.2 a site cannot go back to 0.1.1 (it does not know `mcp_0004_token_names`). Upgrading from 0.1.0 to 0.1.1 also cannot go back.
- Never tried: a real payment at Duitku, also not in its sandbox. Without credentials only vouchers and imported payments can be shown in a browser.
- Known, not changed: a voucher is in the transaction list and its CSV as "Berhasil" with an amount (totals and reports leave it out); `/api/gate-view` has no limit; the gate is no lock, the address of an active material is public.
- Active MCP tools in InfaqLink: only `auth.me` (read-only profile), because `notes` is disabled in `src/project/config.ts`. No infaq, transaction, material, voucher, or report tools exist.

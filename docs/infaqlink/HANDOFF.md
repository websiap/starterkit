# InfaqLink handoff

## Where the work stands (2026-12-31)

- Branch `usecase/infaqlink` of the starter's repository, worktree `../websiap-starterkit-infaqlink`.
- Goal: prepare release 0.1.2 (latest release tag: `infaqlink/v0.1.1`), carrying starter `main` changes through `38c03d5139` (admin password confirmation, own password rate limit, `Pengguna` table URL race fix, MCP install guide and manual token names/lifetimes, HEAD fallback handling, brand `publicSettings` opt-out, cross-area full page reload).
- Added `src/features/infaqlink/upgrade.test.ts` (v0.1.1 → 0.1.2) and the `## 0.1.2` section in `src/project/release-notes.md`. No app code or starter files changed for 0.1.2.
- Verification status: see commit check results before tagging; local commits only, not pushed, not tagged.

## Next

1. Review the `## 0.1.2` release notes and push `usecase/infaqlink`.
2. Release 0.1.2 (skill `websiap-release`): build and verify `release.json` in the ZIP, then tag `infaqlink/v0.1.2`. The version lives only in the tag.
3. Optional starter follow-ups (make on `main`, never on this branch): `McpGuide.tsx` still describes write access to notes even when `notes` is disabled, and `McpGuide.tsx`, `InstallGuide.tsx`, and `Connections.tsx` say `Pengaturan` instead of a project's renamed label (`Pengaturan sistem`).
4. Update the installer's page draft (`docs/installer/content/infaqlink.md` on `usecase/installer`) if needed.

## What exists

- One plugin, `src/features/infaqlink/`. [SPEC](SPEC.md) has the rules, [PLAN](PLAN.md) the history. Tests include `upgrade.test.ts` covering the 0.1.1 → 0.1.2 upgrade (`mcp_0004_token_names`).
- `public/dakwah-*` and `public/infaqlink-logo.png` belong to installs from before 0.1.1: do not delete them. `public/favicon.ico` is gone on purpose (a route answers it); on a merge conflict keep it deleted.

## Good to know

- Dev server: `bun run dev --host 127.0.0.1 --port 5182 --strictPort`. Local account `admin` / `Password123!@#`.
- After updating to 0.1.2 a site cannot go back to 0.1.1 (it does not know `mcp_0004_token_names`). Upgrading from 0.1.0 to 0.1.1 also cannot go back.
- Never tried: a real payment at Duitku, also not in its sandbox. Without credentials only vouchers and imported payments can be shown in a browser.
- Known, not changed: a voucher is in the transaction list and its CSV as "Berhasil" with an amount (totals and reports leave it out); `/api/gate-view` has no limit; the gate is no lock, the address of an active material is public.
- Active MCP tools in InfaqLink: only `auth.me` (read-only profile), because `notes` is disabled in `src/project/config.ts`. No infaq, transaction, material, voucher, or report tools exist.

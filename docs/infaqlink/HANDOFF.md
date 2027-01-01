# InfaqLink handoff

## Where the work stands (2027-01-01)

- Branch `usecase/infaqlink` of the starter's repository, worktree `../websiap-starterkit-infaqlink`.
- Latest released tag: `infaqlink/v0.1.2` (commit `52cc6ee40511abf90807a85ea614e817193b7c41`).
- Goal: prepare release 0.1.3 (local commits only, not pushed, not tagged), carrying starter `main` changes through `6b4ecd1ac` (`SidebarInset` `min-w-0` overflow fix; starter wording respecting `roleLabels`, `nav.rename`, and disabled `notes`).
- Fixed for 0.1.3:
  - Non-admin greeting in `src/features/infaqlink/app/Home.tsx` and `Admin` column in `src/features/infaqlink/audit.ts` now show trimmed `display_name` when set, otherwise `username` (audit log appends `(username)` only when another user shares the effective name case-insensitively). Covered by `src/features/infaqlink/audit.test.ts`.
  - Removed duplicate `tw-animate-css` from `dependencies` in `package.json`, keeping the starter's entry in `devDependencies`.
  - Added the `## 0.1.3` section in `src/project/release-notes.md` and updated `docs/infaqlink/SPEC.md` (no new migrations since 0.1.2).

## Next

1. Review the `## 0.1.3` release notes and push `usecase/infaqlink`.
2. Release 0.1.3 (skill `websiap-release`): build and verify `release.json` in the ZIP, then tag `infaqlink/v0.1.3`. The version lives only in the tag.
3. Update the installer's page draft (`docs/installer/content/infaqlink.md` on `usecase/installer`) if needed.

## What exists

- One plugin, `src/features/infaqlink/`. [SPEC](SPEC.md) has the rules, [PLAN](PLAN.md) the history. Tests include `audit.test.ts` (display name / disambiguation) and `upgrade.test.ts` (0.1.1 → 0.1.2 upgrade, `mcp_0004_token_names`).
- `public/dakwah-*` and `public/infaqlink-logo.png` belong to installs from before 0.1.1: do not delete them. `public/favicon.ico` is gone on purpose (a route answers it); on a merge conflict keep it deleted.

## Good to know

- Dev server: `bun run dev --host 127.0.0.1 --port 5182 --strictPort`. Local account `admin` / `Password123!@#`.
- Upgrading from 0.1.2 to 0.1.3 adds no migrations. After updating to 0.1.2 a site cannot go back to 0.1.1 (it does not know `mcp_0004_token_names`). Upgrading from 0.1.0 to 0.1.1 also cannot go back.
- Never tried: a real payment at Duitku, also not in its sandbox. Without credentials only vouchers and imported payments can be shown in a browser.
- Known, not changed: a voucher is in the transaction list and its CSV as "Berhasil" with an amount (totals and reports leave it out); `/api/gate-view` has no limit; the gate is no lock, the address of an active material is public.
- Active MCP tools in InfaqLink: only `auth.me` (read-only profile), because `notes` is disabled in `src/project/config.ts`. No infaq, transaction, material, voucher, or report tools exist.

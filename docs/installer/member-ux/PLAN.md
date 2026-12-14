# Member UX implementation plan

**Status:** Phases 1–3 pushed. Phase 4.1–4.2 verified locally. Next: 4.3, participant walkthrough. [Specification](./SPEC.md) · [Resume here](./HANDOFF.md)

Work on `usecase/installer`. Paths below are relative to `src/features/installer/` unless noted. Each phase should leave a usable member experience. Check off tasks only after verifying them; record evidence and limitations in the log.

## Existing work to reuse

- The [previous plan](../ui-ux/PLAN.md) shipped the mobile shell, touch fixes, progress UI and auth return handling. Its remaining device checks are still outstanding, not a prerequisite for writing this plan.
- Reuse the [starter slots](../../plugins/SPEC.md) for navigation, sidebar branding and project styles. See `origin/usecase/resto:src/features/resto/client.ts` for the sidebar header pattern and `origin/usecase/lms:src/features/lms/app/MyCourses.tsx` for a catalog entry from a member collection. Do not import across branches.
- Reuse `Offer`, `AppIcon`, `Connect`, `useAddToken`, `DetailDrawer`, `CopyButton` and existing task components. Keep auth, installation, Cloudflare and vault contracts unchanged. No new dependency or starter edit is planned.
- Existing `pages.test.ts` and `releases.test.ts` cover landing links, categories, publication and offered releases. `deploy.test.ts` exercises the deployment engine. Focus new checks on changed UI decisions, not duplicate backend coverage.

## Phase 1 — Fix dead ends and misleading copy

- [x] **1.1 Catalog failure:** In `app/Installer.tsx`, replace the rejection-to-empty fallback for `/api/releases` with a distinct error and in-place retry. Keep loading, empty and filtered-empty separate. Preserve selected app and filters. Do not block an existing upgrade on a failed public list.
- [x] **1.2 Connection ownership:** In `app/Home.tsx`, `app/Accounts.tsx`, `app/Tabs.tsx` and `app/Connect.tsx`, make the active task determine the connection method. Remove duplicate forms and repeated input IDs. Domain must always use the zone-capable API token path.
- [x] **1.3 Copy:** Apply the spec's terminology and correct live-token vs encrypted-storage claims across `landing/Landing.tsx`, `app/Installer.tsx`, `app/Connect.tsx` and account help. Explain R2 activation before a visitor or member grants access, including direct app links.
- [x] **Verify:** Simulate a 503 followed by success and a separate successful empty response. On Domain with no connection, expired access or OAuth-only access, verify one relevant prompt and no misleading OAuth action. Check both the landing card and the selected app notice for the R2 disclosure.

## Phase 2 — Put discovery before authorization

- [x] **2.1 Catalog:** Start `/app/pasang` at the catalog. Use existing offer data for cards and details, screenshot fallback and prerequisites. Retain search, categories, ordering and scroll position. Do not call `loadRelease` just to preview an offer.
- [x] **2.2 Selection:** In `app/Installer.tsx`, separate preview from installation intent. Route `?app=` to details; preserve explicit upgrade targets, hidden installed apps, unavailable offers and OAuth `returnTo`. Prevent stale app/account configuration after switching selections.
- [x] **2.3 Connection:** On both desktop and mobile, prefer OAuth when appropriate; keep manual tokens available, explain first-time signup and expose cancellation/retry. Preserve account choice and resume the right step, without auto-installing.
- [x] **2.4 Completion:** Update setup, address, progress and success copy. Keep kit, backup and retry safeguards. Update the empty launcher steps in `app/Home.tsx` and the catalog label in `client.ts` in the same phase so they match the new order.
- [x] **Verify:** Browse with zero connections and inspect requests: no token prompt, Cloudflare call for discovery or ZIP download before proceeding. Exercise one and multiple accounts, cancellation, return from login, a hidden upgrade and a selected release withdrawn mid-flow. Verify a new install and an upgrade lead to different next actions using safe fixtures.

## Phase 3 — Make opening the app the default

- [x] **3.1 Launcher:** In `app/Home.tsx`, prioritize opening a ready app, including when an update is available. Prioritize first setup when needed. Separate probe state from management access and prevent isolated button wraps.
- [x] **3.2 Management:** Replace the mobile tab strip with task navigation. Keep the current query keys and return paths, consolidate duplicate actions, and group Backup and Kit without combining their operations. Reuse `app/Tabs.tsx`, `app/Upgrade.tsx`, `app/Usage.tsx` and `app/Uninstall.tsx`.
- [x] **3.3 Accounts:** In `client.ts` and `app/AccountsPage.tsx`, label the destination Cloudflare, lead with account state and show sync help when relevant. Keep the existing account menu for profile, theme and logout.
- [x] **Verify:** Use a populated launcher with active, setup-pending, update-ready and unreachable apps. Open a ready app with no management token. Check every task link in the spec, keyboard back/focus, direct `?tab=kit` vs `?tab=backup`, and OAuth return. Confirm opening the overview triggers no recovery code or kit read. Stop before any destructive confirmation.

## Phase 4 — Brand continuity and usability validation

- [x] **4.1 Brand:** Scope project theme overrides via `src/project/head.tsx` and the installer plugin. Use existing brand settings and the app sidebar slot where needed. Keep uploaded icons, starter auth behavior, and the existing theme-color rules for public pages. Leave `/admin` untouched.
- [x] **4.2 Visual review:** Compare landing → login/signup → catalog → launcher in both themes. Check focus, labels, status contrast, wrapping, browser zoom and reduced motion. Reuse the earlier device checklist for keyboard, safe areas and touch behavior; report actual devices separately from emulation.
- [ ] **4.3 Member walkthrough:** Ask a non-technical participant to choose an app, explain prerequisites before connecting, set it up with a safe test account, open it again with management disconnected, and find a data backup rather than a recovery kit. Record where help was needed. Do not infer user success from automated checks.

## Verification and completion

For implementation phases, run `bun run check`, `bun run test` (not `bun test`) and `bun run init-project --check`. Use a local member at 360×800 and 1280×800, light and dark. Keep fixtures separate from real data. Use existing tests for established contracts and a focused regression check for new logic. Do not add a browser framework just for this plan.

Real OAuth, billing prompts and deployment require an explicitly authorized test account; mark them unverified if unavailable. Never record secrets in screenshots or logs. Record phase outcomes here and replace [HANDOFF.md](./HANDOFF.md) when pausing. Keep the project-wide [installer handoff](../HANDOFF.md) current when implementation begins.

## Log

- Planning: approved review direction committed in `a1d13421d`.
- Added `bun run demo` (`17f61d6fe`): isolated, in-memory fixtures for six offers, four app states and account usage. See [README](../../../README.md) for URLs and limits.
- Phase 1: replaced the catalog failure fallback with query retry, preserved filters and independent direct offer loading, moved connection ownership to the active task, and clarified token handling and R2 activation. Added a landing card regression assertion. `bun run check`, `bun run init-project --check` and `bun run test` passed (62 files, 591 passed, one skipped).
- Browser: reproduced 503 → false empty and duplicate token inputs before the fix. Verified retry with preserved search/category, empty and filtered-empty, and a direct offer request during a catalog failure. Domain had one token field with disconnected, expired and simulated OAuth-only access; R2 notice appeared before OAuth. Checked both themes at 360×800 and 1280×800 for Domain and the R2 direct link. No real deployment, credentials, physical device or participant test.
- Phase 2: catalog and detail drawer before account access, explicit install choice, OAuth-first connection with manual fallback, account-scoped configuration, updated navigation and onboarding. Regression test for ambiguous and missing target accounts in `deploy.test.ts`. Final `bun run check`, `bun run init-project --check` and standard `bun run test` passed (62 files, 592 passed, one skipped). One earlier targeted run hit a 5-second timeout in a landing test; the final run used normal timeouts.
- Browser: 360×800 and 1280×800, light and dark, discovery without relay/ZIP calls, filter and scroll restoration, connection UI. Local Worker login → signup → selected detail with mock catalog; retry, empty and unavailable states. Isolated browser fixtures simulated multiple accounts, selection reset, missing target, OAuth denial/resume and management return, withdrawn offer, new install and hidden upgrade with public catalog unavailable. The last two used an in-memory ZIP and simulated relay; no real authorization, Cloudflare change or deployment.
- Phase 3: restored Open as the primary launcher action when an update is offered. Setup takes priority when unfinished. Added probe-status regression coverage, grouped task navigation with the existing URL keys, on-demand sync help and clearer disconnect confirmation. `bun run check`, `bun run init-project --check` and `bun run test` passed (62 files, 593 passed, one skipped).
- Browser: demo at 360×800 and 1280×800 in both themes. Checked launcher actions, account usage, keyboard focus and all six tasks, legacy redirects and separate backup/kit links. No kit read or code request on overview. Simulated OAuth return, account sharing, API-token sync entry, a blocked close during upgrade and a custom-domain click without a token (navigation intercepted, not a live app). Cancelled deletion and disconnect before confirmation. No real Cloudflare changes, physical phone or participant test.
- Phase 4.1–4.2: shared the house/keyhole SVG and Plus Jakarta Sans with the public landing page. Scoped the member palette to login, signup and the app, including the demo. Preserved uploaded logos, the starter admin theme and the existing icon/theme-color rules. Added a route-scope regression test. Typecheck, starter ownership check, build (including the CSS and SVG) and Vitest passed: 62 files, 594 passed, one skipped.
- Verified localhost Worker login and registration returns, enabled/disabled signup, theme selection, empty member home, uploaded light/dark test logos and admin isolation. The first Worker needed a restart to pick up new Tailwind classes; verified the mobile logo cap and dark mark after restart. Regenerating temporary secrets on restart invalidated password verification against the earlier test data; repeated login with a fresh isolated fixture.
- Browser emulation: compared 360×800 and 1280×800 in both themes (landing intentionally stays light), plus a 640×400 reflow check and simulated 2× zoom. Checked keyboard focus, sampled accessibility-tree names, reduced motion, contrast of buttons, muted copy and status badges, and the last launcher row above the bottom nav. Populated pages were demo fixtures. No physical safe-area, on-screen keyboard, screen reader, live install or participant test.
- Branding revision: replaced the house and indigo palette with the supplied WebSIAP wordmark, W monogram and red. Removed the hidden embedded bitmap (49,758 → 8,474 bytes; zero changed pixels at 945×200). The dark SVG fragment changes the lettering only. Regenerated the favicon, Apple touch and manifest icons. Admin uploads still take priority.
- Verified landing, login, signup, launcher, catalog and management at 360×800 and 1280×800 in light and dark browser settings. Checked the collapsed sidebar, sampled contrast, logo and icon uploads, and manifest handoff on an isolated Worker. Build, typecheck and starter ownership checks passed. Eight tests or hooks timed out on the first full run; a standard rerun with the test Worker stopped passed (62 files, 594 passed, one skipped). Actual home-screen installation on a device remains unverified.

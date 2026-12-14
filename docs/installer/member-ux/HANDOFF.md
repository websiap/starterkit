# Member UX handoff

**Branch:** `usecase/installer` · **Review baseline:** `260e0f8aa` · **State:** documentation only, uncommitted at handoff. No runtime, test, configuration or deployment changes.

## Resume

1. Read the [project handoff](../HANDOFF.md), [project rules](../../../AGENTS.project.md), [member spec](./SPEC.md) and [plan](./PLAN.md). The plan owns task status and the log. This folder is separate from the [previous UI/UX pass](../ui-ux/PLAN.md).
2. Wait for implementation approval. Then start **Phase 1, task 1.1** in `src/features/installer/app/Installer.tsx`. Find the `getJson<Catalog>('/api/releases')` rejection handler that calls `setReleases([])`. Reproduce a 503 vs a successful empty list and verify retry before changing the order of the wizard.
3. Next, inspect `AccountBar` and `NeedsToken` in `app/Accounts.tsx`. Both can render a connection form. The top one currently recommends generic OAuth even on Domain, which requires an API token with zone permissions.

## What was decided

The member experience should favor choosing an app before authorizing Cloudflare and opening a ready app before maintenance. Keep existing URLs, hidden upgrades, account protections and technical safeguards. The previous D1/D2 defaults are superseded: align member branding and group data backup with the recovery kit while keeping them distinct. The Cloudflare destination stays separate from the existing profile menu.

## Evidence and limits

- Local review used member registration, an empty catalog, and simulated offers, installations, connection responses and failures. The selected app survived login → signup. Both an empty catalog and a simulated 503 showed the same empty message. The duplicate Domain connection paths and a wrapped setup-card action were visible on mobile.
- Browser observations at 360×800 and desktop widths including 1280×800 are not physical phone or user research results. The temporary review environment was removed. Create fresh local fixtures; no test account, token or screenshots are supplied here.
- No real Cloudflare deployment, OAuth round trip, payment activation, screen-reader audit or participant walkthrough was performed. See the project handoff for outstanding OAuth client scope requirements and the prior device checks. Do not mark those complete from this review.
- This is a planning handoff, not a release checklist. Run the implementation gates in the plan once code changes begin.

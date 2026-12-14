# Member UX handoff

**Branch:** `usecase/installer`. Phases 1–3 and 4.1–4.2 including the red logo revision are on origin. The Navy palette change is local only. No deployment. See [PLAN.md](./PLAN.md) for status and evidence.

## Resume

Read the [project handoff](../HANDOFF.md), [project rules](../../../AGENTS.project.md) and [SPEC.md](./SPEC.md). Option B is approved: member controls and straight active indicators are navy; the landing page keeps red actions. Member icon colors are keyed by icon, not app name. Next validation: **4.3**, a walkthrough with a nontechnical participant. Ask them to choose an app, explain its requirements, set it up, reopen it with management disconnected and find a data backup. Record any help needed. Use only an explicitly authorized test account for a live install. Physical phone and screen reader checks are still open.

## Local review

- `bun run demo`: [catalog](http://127.0.0.1:5299/app/pasang), [launcher without a connection](http://127.0.0.1:5299/app?connection=none), [management](http://127.0.0.1:5299/app?view=3). In-memory fixtures only. No real credentials, downloads or writes. Login and signup need a local Worker; signup remains closed by default.
- `src/project/head.tsx` loads `theme.css` only for the member area and login/signup. The demo links it directly. `app/MemberBrand.tsx` uses the sidebar and header slots. Uploaded logos take priority. `public/brand/logo-websiap.svg#dark` switches only the lettering to white. The W monogram is used on mobile and in the collapsed sidebar. `/websiap.webmanifest` provides default icons; an uploaded icon switches pages back to the starter manifest. Landing stays light. Leave admin and starter files alone.
- Restart Vite if new Tailwind classes are missing from the served stylesheet. Keep local Worker secrets stable across restarts with the same test database. Preserve the deep links, busy guards and separate backup/kit actions from Phase 3.

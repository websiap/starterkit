---
name: websiap-spec
description: Write or change a websiap project's requirements in docs/<project>/SPEC.md (scope, roles and access, data model, features, decisions, acceptance checks) and keep spec-interactive.html in step. Use when the user describes what an app should do, asks for a spec or requirements, or changes a decision.
---

# Write the spec

`docs/<project>/SPEC.md` says what the app does. It wins over the prototypes and `spec-interactive.html`. The plan (`websiap-plan`) builds from it. The template came with `bun run new-project`; in a project without it, copy `templates/project/docs/SPEC.md` from the starter and fill `{{project}}`, `{{appName}}`, and `{{date}}`.

## When to use

- A new project, after `websiap-new-project`.
- The user adds, removes, or changes a feature, rule, role, or decision.

## How

1. Read `AGENTS.project.md`, the current SPEC, and the handoff. Ask the user what is unclear before writing rules down; do not invent business rules.
2. Look for an existing way first: the starter's plugins (`src/features/`), `README.md`, `docs/plugins/SPEC.md`, and other projects that solved the same thing (uploads, search, slugs, sockets, jobs). Name what the app reuses.
3. Fill the sections in order:
   - **1 Scope**: in scope; out of scope unless the user asks; where the app deliberately differs from a reference product (behaviour only, never its code, text, or images).
   - **2 Roles and access**: the Role | Sees | Changes table. Access is decided in the Durable Object; a record the user may not see answers 404.
   - **3 Data model**: one subsection per table; money as integer rupiah, dates as ISO strings.
   - **4 Features**: one section each, with screens, actions, rules, and each rule's Indonesian error message.
   - **Decisions**: numbered, in bold, dated with who decided. A change keeps the old decision and adds "Changed on <date> from ...".
   - **Acceptance**: `TC-xx` rows, each an observable behaviour proved by a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.
4. Add new domain terms to the table in `AGENTS.project.md` (one name per concept, in code and in the UI).
5. Update `spec-interactive.html` after SPEC, never instead of it. It is optional: delete sections that say nothing.
6. Set the status line: `draft (<date>)` until the user approves; then `approved by the user on <date>`. Approval covers the document, not the build.

## Rules

- SPEC, PLAN, and code use English; UI text, error messages, the prototypes, and `spec-interactive.html` use the app's language: Indonesian, unless the app is for Malaysia (`locale: 'ms-MY'`, which also puts the starter's own screens in Malay). Say which in **Scope**.
- A requirement that needs a starter change (a filter or slot) says so; it is built on the starter first.
- Do not plan a check the starter or another project already proves.
- Keep it short: a rule appears once, in the feature it belongs to.
- The spec changes documents only: SPEC, the terms in `AGENTS.project.md`, `spec-interactive.html`, and the handoff. Code and `src/project/config.ts` wait for the plan.
- When the user cannot answer, write the likeliest choice as a decision marked "proposed, not confirmed" and list it under **Open questions**.

## Done when

- Every feature has its rules and messages, and every rule has an acceptance check.
- Open questions are listed in the SPEC's **Open questions** section, not guessed.
- The status line is current, and `PLAN.md` (if it exists) still matches; otherwise update it with `websiap-plan`.
- `websiap-handoff` records where the spec stands.

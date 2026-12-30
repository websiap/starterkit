# RuangJadwal: requirements and design

Status: draft (2026-12-30). <!-- "approved by the user on <date>"; approval covers this document, not the build. -->

<!-- One paragraph: who the app is for, the problem it solves, and the reference product if any (behaviour only, never its code, text, or images). -->

Companions: [`spec-interactive.html`](spec-interactive.html) (overview and rule simulator) and [`prototypes/`](prototypes/index.html) (screens). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

<!-- In scope, as bullets. -->

Out of scope unless the user asks:

- <!-- what a reader might expect but is not built -->

### Where we deliberately differ from the reference

<!-- Delete when there is no reference product. -->

## 2. Roles and access

<!-- Each role, what it sees and changes, and how access is decided (in the Durable Object). A record the user may not see answers 404. -->

| Role | Sees | Changes |
|---|---|---|
| Admin | | |

## 3. Data model

<!-- One subsection per table: columns, keys, and the rules the server enforces. Money as integer rupiah, dates as ISO strings. -->

## 4. Features

<!-- One numbered section per feature (4, 5, ...): screens, actions, rules with their Indonesian error messages, edge cases. -->

## N. Decisions (user, 2026-12-30)

<!-- Numbered and in bold, one per decision. When one changes, keep it and add "Changed on <date> from ...". -->

1. **<!-- decision -->**

## Open questions

<!-- What the user has not answered yet, each with the decision it blocks. Remove a question once it is answered and recorded above. Delete the section when it is empty. -->

## N. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | <!-- observable behaviour --> |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.

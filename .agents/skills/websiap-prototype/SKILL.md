---
name: websiap-prototype
description: Build clickable HTML prototypes of a websiap project's screens in docs/<project>/prototypes, with fake data in localStorage, roles, and the starter's look, so the user can review screens before the build. Use when the user asks for a prototype, mockup, or screen design, or to show a flow before building it.
---

# Build prototypes

Static pages in `docs/<project>/prototypes/`, with no build step: Tailwind and Lucide from a CDN, the starter's theme, and a fake database in `localStorage`. They show intent in Indonesian; `SPEC.md` stays the source of truth.

## When to use

- After SPEC has a draft, to review the main screens with the user.
- When a flow is easier to agree on by clicking than by reading.

## The kit

| File | Gives |
|---|---|
| `assets/theme.js` | `window.P`: `rp` (rupiah), `digits`, `icons()` (renders Lucide), `toast`, `open`/`close` (dialogs), `tabs` |
| `assets/shell.js` | `window.UI`: `esc`, `date`, `sheet`, `dialog`, `field`, `head`; draws the sidebar and top bar from `window.PROTO` |
| `assets/data.js` | `window.S`: `db`, `today`, `save`, `reset`, `role`, plus the app's rules (`S.addItem`) that throw Indonesian messages |
| `index.html` | page cards, the role switch, and a reset button |
| `app-example.html` | a page to copy |

`window.PROTO = { app: { name, tagline, home }, roles: [{ id, label, user: { name, detail } }], nav: [{ label, roles?, items: [{ id, label, icon, href }] }] }` (in `data.js`) defines the menu per role.

## How

1. Copy `app-example.html` per screen (`app-<screen>.html`). Each page has `<main id="page" data-page="<nav id>" data-title="...">` and a `render()` that draws from `S.db` and ends with `P.icons()`. Keep the script order: `theme.js`, Tailwind `@tailwindcss/browser@4.3.3`, `lucide@1.70.0`, `data.js`, `shell.js`.
2. Put rules in `data.js` as functions that check, throw the SPEC's Indonesian message, change `S.db`, and `S.save()`. The page catches and shows `P.toast(message)`. These rules mirror SPEC; they are not the server.
3. Seed data that looks real (Indonesian names, rupiah amounts). When the seed's shape changes, bump the storage key (`<project>-proto-v1` → `-v2`) so old browsers reset.
4. Use the starter's classes: `btn btn-primary`, `btn btn-outline`, `input`, `tbl`, `tabs-trigger`, and `proto-note` for a note to the reviewer.
5. Add the page to `PROTO.nav` and to the cards on `index.html`.
6. Serve and check at desktop width and at 360 px, with each role:

```sh
python3 -m http.server -d docs/<project>/prototypes 8080
```

## Rules

- No build tools, packages, or frameworks: plain HTML and the kit. Never import from `src/`.
- Behaviour only from a reference product: never its code, text, or images.
- A prototype that disagrees with SPEC is wrong: fix one of them the same day and say which.
- Do not publish prototypes to an outside host unless the user asks.

## Done when

- Each main screen in SPEC has a page; every role sees its menu; rules show their messages.
- The browser console shows no errors; the layout holds at 360 px.
- PLAN's setup step "Prototypes reviewed" stays open until the user has reviewed them.

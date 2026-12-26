# lynk.id research (2026-12-16), the reference product

Input for Kioslink (`usecase/kioslink`). Observed in a free
test account, on public pages, and in the official API docs.

Goal stated by the owner: lynk.id users should feel at home with little re-learning. Keep menu tree, block
names, form order and buyer flow. Copy no code, markup, images, themes or long text, and never use the name or
logo (same boundary as `usecase/shopkit` has for Berdu).

## Admin menu

- Home: total views and clicks, lifetime sales and orders, shortcuts, share link
- My Lynk: tabs "My Link In Bio" and "Landing Pages"
- Appearance: layout (Classic, Modern, Clean), banner, avatar, about, 17 social links, 10 theme presets,
  background (flat, gradient, image), button style (fill, outline, hard/soft shadow, special), 16 fonts, CTA style
- Statistics: views, clicks, sales, social icon clicks, sales distribution, top 5, URL params, per-product
  views/sold/amount/conversion; separate Auto DM tab
- Orders: status tabs (Pending, New, Processing, On Delivery, Success), filters (type, courier, source), labels,
  detail pane
- Settings: My Account, Store Management, Payout, Advance, Site, Integrations, Multi Admin
- Marketing: Affiliates, E-Mail Marketing, WhatsApp Blast, Clip Campaign, Automate Workflow, Vouchers,
  Instagram Auto DM

## My Link In Bio editor

Left: pages (Home plus extra pages), "Add new block", block list with drag handle. Right: live phone preview.

Block row menu: Show/Hide, Publish, Highlight, Add wiggle effect, Analytics, Copy Checkout Link, Duplicate,
Move Block, Delete. A saved product shows a dialog with "Product Link" and "Checkout Link".

## Block types

| Group | Block | Main fields |
|---|---|---|
| Basic | Image | title, picture |
| Basic | Text | rich text, text and background colour |
| Basic | Link | icon or thumbnail, title, URL, colours, release time, layout (Default, Large Image) |
| Basic | Video | YouTube or TikTok URL |
| Basic | Social Connect | connect X, YouTube, TikTok; shows follower totals |
| Money | Digital Product | "Simple" or "Flexible" template; image/video, title, description, platform options (upload, PDF, G-drive, other), price, sale price, pay what you want, flash sale, quantity, per-checkout limit, CTA text, add-ons, reviews (10), certificate |
| Money | Blog | cover, title, synopsis, chapter list, free or paywall |
| Money | Appointment | 1:1 or group, timezone, slots; asks to connect Google Calendar |
| Money | Event | single or multi ticket, date, online link or venue per ticket, ticket quantity |
| Money | Course | outcomes, prerequisites, audience, attachments, chapters |
| Money | Supports | pay any amount or "buy me a ...", one time or recurring |
| Money | Affiliate Products | pick from the platform catalogue |
| Money | Email & Phone | email or phone, custom fields, success message, legal text, subscriber list |
| Money | Physical Product | category, variants, weight and size, origin, couriers |

Shared product options: release time window, WhatsApp notification (Rp600 per transaction), custom email
message, show units sold, block layout (Default, Grid, Large Image, Compact), questions for the customer,
per-product Meta Pixel/CAPI, GTM, GA4, Google Sheets integration.

## Buyer side

- Storefront `/<username>`: menu, search, cart, avatar, social icons, blocks, extra pages as tabs
- Product `/<username>/<code>`, checkout `/<username>/<code>/checkout`
- One-page checkout without an account: items, email, summary (subtotal, discount, convenience fee, total),
  voucher, payment method, terms and contact consent, "Buy Now - IDR x"
- Member Area: email OTP login, "My Purchase", course access

## Vouchers

Single code or generated one-time codes, quantity, period, product price or shipping, percentage or nominal
(with cap), minimum purchase, shown to buyers or private, applies to all, selected or all but selected products.

## Settings

- Account: profile, password, shop policy, search indexing, chat icon (WhatsApp/Telegram), delete account
- Store: payment methods and fee passing, VA/QRIS duration (10 min to 1 day), follow-up text, PDF watermark,
  copyright registry, member points, social proof popups, multi-event check-in
- Payout: balance, withdraw, bank account
- Advance: Meta Pixel + CAPI, GTM, GA4, UTM, meta title/description, hide logo
- Site: custom or external domain
- Integrations: Google Calendar, webhook (history, resend, merchant key), Telegram, API keys
- Multi Admin: team and roles

## Landing page builder

Tabs Content, Design, Settings; Save and Save & Publish. Components: Text, Button, Divider, Column, Section;
Image, Slider, Grid, Video, Video + Image; Card, List, FAQ, Testimony; Countdown, Checkout Form; Embed Link,
Embed, HTML.

## Plans (lynk.id/pricing)

Basic free; Pro Rp99,000/month; Brandpreneur on request. Transaction fee 5% (Basic), 3% (Pro); withdrawal
Rp5,000 (Basic), free (Pro). Pro: custom domain, no logo, 5 pages (2 free), 100 public affiliate links (5 free),
480 min course video (10 free), WhatsApp broadcast, workflow, CAPI, watermark, team.

## Open API (official)

Docs: https://api.lynk.id/docs, one-file guide https://api.lynk.id/docs/ai-guide.md, spec
https://api.lynk.id/openapi.yaml. Bearer key `lynk_sk_...`. Endpoints: blocks, appointment slots, payment
methods, shipping, checkout preview/create/result, carts, order by id. Webhooks `payment.received` and
`payment.expired`, header `X-Lynk-Signature = sha256_hex(grandTotal + refId + message_id + merchantKey)`.

Migration: product blocks can be imported with the seller's key (name, description, price, image URL, variants,
add-ons, questions, stock). No endpoint for product files, buyers or an order list, and no link/text blocks in
the block list as documented ("product blocks").

Checked again on 2026-12-26 (documentation version 1.0.0, read without a key):

- Block types: digital, course, video, chat, content, event, physical, support, appointment. `GET /v1/blocks` leaves
  out hidden and unpublished blocks. Follow `next_cursor` until null; pages may be short, the first may be longer.
- `GET /v1/blocks/{id}` gives the description as HTML (`description_text` is cut at 500 characters). Stock is only
  "unlimited" and "in stock", never a number. Add-ons are id, name, price. Questions may have choices.
- `price` is the price now: during a sale the sale price, with `original_price`. No start or end of a sale is given.
- The documentation's own example has a suggested price below the minimum, and an SVG image.
- Still no files, buyers, order list, reviews, vouchers, or link and text blocks.
- Limits: 60 requests a minute per key, `429` with `Retry-After`. Errors for the import: `INVALID_API_KEY`,
  `API_KEY_EXPIRED`, `API_ACCESS_DISABLED`, `BLOCK_NOT_FOUND`, `RATE_LIMITED`, `LYNK_UNAVAILABLE`. A seller has at most
  2 active keys. The documentation does not say which plans have API access (a free account has it, see below).
- Webhooks are now signed with `X-Lynk-Signature-V2` (HMAC-SHA256 over the timestamp and body); the signature above is
  deprecated. Not used by the import.

Seen with a real key on 2026-12-26 (free plan, key revoked afterwards):

- A free account can create API keys: at most 2 active, valid for 30 days, 90 days, 1 year, or without an end.
- Images come from `https://cdn.lynkid.my.id`, as WebP.
- `buyer_fields` only says whether a field is required, so an optional phone field looks the same as none.
- A choice question: `{"type":"multiple_choice","title":...,"key":...,"required":true,"choices":["Pemula","Mahir"],"is_other":false}`.
  `is_other` is "Add Other" in the seller's form. Neither the documentation nor the answer says that a buyer may pick more
  than one, and `custom_answers[].answer` is a single text.

## Public storefronts to study

| Page | What it shows |
|---|---|
| https://lynk.id/edutify | long sales page, 40+ items, extra page, event poster |
| https://lynk.id/agusleo | theme, social icons, HTML profile card, high-ticket products, extra page |
| https://lynk.id/nrhouse | custom HTML hero with stats and product cards, long catalogue |
| https://lynk.id/akademicreatorid | course access and e-book catalogue, strike-through prices |
| https://lynk.id/20fit | physical and digital mixed, separate shop page |
| https://lynk.id/dagelan | minimal single product |

Complex stores rely heavily on custom HTML inside Text blocks for heroes, stats and product cards.

## Feasibility on the starter (Free plan, one owner per deployment)

Reusable from other branches (copy the approach, do not import across branches):

| Need | Source |
|---|---|
| Products, variants, stock, checkout, orders, vouchers, customers, shipping rates, pre-order | `usecase/shopkit` |
| Duitku payments | `usecase/shopkit`, `usecase/event`, `usecase/infaqlink`, `usecase/donations` |
| QRIS matching | `usecase/qris-bridge` |
| Tickets, check-in, custom questions | `usecase/event` |
| Course player and progress | `usecase/lms` |
| Support/donation page | `usecase/donations` |
| Link stats, QR | `usecase/pintaslink` |
| Blog, pages, media in R2 | `usecase/blog`, `usecase/cms` |
| WhatsApp Cloud API, Cal.com booking, AI chat | `usecase/sapabot`, `usecase/flowkit` |
| Email, Google login, accounts, MCP, backup | `main` |

Not found in any branch (searched all `origin/usecase/*`, `src/features`): affiliate system, Google Calendar
sync, PDF watermarking, Instagram API, Meta Pixel/CAPI, custom hostname automation.

Hard or not suitable:

- Multi-creator SaaS holding buyers' money with withdrawals: payment-provider licensing and KYC, and one Free
  plan `Db` (100k rows written/day) shared by every creator. Shopkit lists store-per-tenant SaaS as a non-goal.
- Cross-seller affiliate catalogue and Clip Campaign (balances, payouts, social view tracking): need that SaaS.
- Hosting course video: use YouTube or another video host.
- Follower totals and Instagram Auto DM: platform app review; Auto DM is possible but is its own project.
- PDF watermarking: CPU cost unproven on Workers/DO; test before promising.

## Decision (2026-12-16, user)

One deployment per creator (self-hosted, fits the starter and the web installer).

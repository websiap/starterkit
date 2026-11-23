# DonasiAja feature inventory

> **Scope reset, 2026-11-23:** the app was cut down to campaigns, donations and payments ([SPEC.md](SPEC.md), "Scope"). Parts of this document describe removed features (donor accounts, parties, verification, CS assignment, contacts and follow-up, fundraisers, imports and migration, embeds, tracking); they are kept as history. Where they disagree with SPEC's Scope section or the code, those win.

Status: **dispositions approved by the user, 2026-11-22** (PLAN phase 0 exit). Rebuilt 2026-11-21 from the legacy source; replaces the lost session-local notes. A later change of disposition is recorded here and in the PLAN log.

This is the checklist behind "no feature silently omitted": every feature found in DonasiAja 2.2.5 has one row with its evidence, its disposition and the phase that delivers it. A feature missing from this file was missed by the inventory, not dropped on purpose; add it here before deciding.

## Sources and method

- DonasiAja 2.2.5 source (`donasiaja/`, 422 PHP files, about 84,500 lines without vendored libraries) and the plugin SQL dump, both in the user's local `Resources/donasiaja/` folder (location differs per computer; see SPEC.md).
- Read statically: hook, AJAX and shortcode registrations, the URL router (`donasiaja_url_handler`), the admin menu (`donasiaja_modifymenu`), page tab and field labels, the installer's table list, the dump's table structures and the names (not the values) of the `dja_settings` keys.
- Not exercised: no request was sent, no gateway, callback, send, import or payout ran. "Evidence" means the code exists, not that it works on the live site.
- No donor records, credentials, hashes or setting values are copied here.
- Evidence column: `P:<line>` is a line in `donasiaja-plugins.php` (28,685 lines); other files are named relative to `donasiaja/`. Line numbers are for 2.2.5 and locate the function start.

## Disposition legend

| Disposition | Meaning |
|---|---|
| **Keep** | Same capability, rebuilt natively (starter UI, Durable Object SQL). |
| **Change** | Kept, with a deliberate behaviour change; the note says what and why. |
| **Manual** | The automated send becomes a CS compose task (`wa.me`, marked sent or skipped) or an in-app alert; the automated sender is optional phase 12. |
| **Drop** | Not carried over. Its data, if any, goes to the restricted migration archive. |
| **Archive** | Data only: preserved in the migration archive, no live feature. |
| **Later** | Kept, but in optional phase 13, outside the release gate (user decision 2026-11-22). |
| **New** | Not in DonasiAja; added by a user decision. |

Phases follow PLAN.md: 0 setup, 1 accounts, 2 campaigns, 3 forms and manual checkout, 4 Duitku payments, 5 contacts and follow-up tasks, 6 referrals and payouts, 7 reports and spreadsheets, 8 embeds, tracking and settings, 9 migration, 10 backup and recovery, 11 release, 12 optional senders, 13 optional other gateways and Moota.

## 1. Public pages and routes

The router answers `/<page>/…` paths itself (P:25704). The page slugs for donate, thank-you, login and register are settings (`page_donate`, `page_typ`, `page_login`, `page_register`).

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 1.1 | Campaign page, mobile style | `donasiaja-campaign.php` | Keep | 2 | One responsive page replaces the two styles. |
| 1.2 | Campaign page, desktop style (`campaign_style`) | `donasiaja-campaign2.php` | Change | 2 | Folded into the responsive page; the setting is archived. |
| 1.3 | Draft preview (`/preview/<slug>`) | P:25815 | Keep | 2 | Requires an authorized session. |
| 1.4 | Donate form page, with amount in the path (`/campaign/<slug>/<page_donate>/<amount>`) | P:25830, `donasiaja-form.php` | Keep | 3 | Prefilled amount kept as a query or path alias. |
| 1.5 | Thank-you page after submit (`page_typ`) | `donasiaja-typ.php` | Change | 3 | Becomes the private invoice page (capability link, DESIGN §6). |
| 1.6 | Payment page by invoice number (`/payment?inv=`) | P:25927 | Change | 3 | Predictable invoice id no longer grants access; old URLs need owner/staff login or recovery. |
| 1.7 | Redirect to a hosted payment URL (`consolidated` payment number) | P:25949 | Keep | 4 | Duitku POP hosted page and return; other providers in phase 13. |
| 1.8 | Campaign search page | `donasiaja-search.php`, P:4905 | Keep | 2 | Public listing with search (prototype `pub-beranda.html`). |
| 1.9 | Public profile page of a member/organization | `donasiaja-profile.php` | Keep | 2 | Shows only public profile fields. |
| 1.10 | Referral join page | `donasiaja-referral.php`, P:8374 | Keep | 6 | |
| 1.11 | Login, register, change password, reset password pages | `donasiaja-login.php`, `-register.php`, `-changepass.php`, `-resetpass.php` | Change | 1 | WhatsApp-number login; reset through CS/administrator (self-service reset is phase 12). |
| 1.12 | Replace `wp-login.php` with the plugin login (`login_setting`) | P:25730 | Drop | – | WordPress plumbing; the starter owns login. |
| 1.13 | E-receipt (`/ekuitansi`) | `admin/f_print_kuitansi.php` | Keep | 3 | Printable receipt with minimal public QR (DESIGN §6). |
| 1.14 | Certificate (`/sertifikat`) | `admin/custom/f_print_sertifikat.php` | Drop | – | Not needed at first (user, 2026-11-21); can be added later as a printable layout. |
| 1.15 | Per-site custom receipt and certificate for one domain | P:25912, `admin/custom/` | Change | 3 | Hard-coded hostname becomes a configurable receipt layout, no per-domain code; the certificate part drops with 1.14. |
| 1.16 | 403 page | `donasiaja-403.php` | Drop | – | The starter has its own error pages. |
| 1.17 | Language prefix `/en`, `/id` in paths | P:25750 | Drop | – | Not used (user, 2026-11-21). Campaign, referral and invoice links of the migrated site stay as aliases (phase 9). |
| 1.18 | Hidden maintenance route (`nrmlz?…`) that rewrites the license row from a URL | P:25874 | Drop | – | Vendor control channel reachable by URL; never carried over. |

## 2. Campaigns (internal)

Editor: `admin/f_donasiaja_data_campaign.php` (8,827 lines); save P:11536. Table `dja_campaign` (about 100 columns).

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 2.1 | Create, edit, publish | P:5060, P:11536 | Keep | 2 | |
| 2.2 | Status Draft / Published / Pending review / Archived / Unlisted (`publish_status` 0–4) | data_campaign:7275 | Change | 2 | Split into lifecycle + `listed` (DESIGN §3). |
| 2.3 | Clone campaign | P:12256 | Keep | 2 | Does not copy donations. |
| 2.4 | Delete campaign; setting whether deleting is allowed (`del_campaign_setting`) | P:11955 | Change | 2 | Archive instead of delete once a campaign has donations. |
| 2.5 | Title, slug, cover image, story (rich text), location name + Google Maps link | `dja_campaign` | Keep | 2 | Story sanitized (DESIGN §6). |
| 2.6 | Target amount, unlimited target, end date, reached status | `target`, `end_date`, `reached_status` | Keep | 2 | |
| 2.7 | Stop accepting donations at target (`limitted_donation_button`) | settings | Keep | 3 | Target is a progress target (DESIGN §3). |
| 2.8 | Categories: add, rename, private flag (hidden from listings), delete | P:16822, P:16859, P:16890, P:16925 | Change | 2 | Managed from the campaign list ("Kelola kategori"). Deleting a category still in use first moves its campaigns to another one (legacy deleted it and left campaigns without a category). Display order on the public tabs added (user, 2026-11-22). |
| 2.9 | Campaign updates ("Info update") | P:12491, P:11876, P:12428 | Keep | 2 | |
| 2.10 | Per-campaign currency | `currency` | Keep | 2 | IDR/MYR, never mixed in totals. |
| 2.11 | Organization or campaigner shown as owner (`user_id`, `fundraiser_id`), "update campaigner" | P:10108 | Change | 2 | Campaigns are internal (SPEC); owner becomes a display snapshot. |
| 2.12 | Campaigns needing review counted in the menu | menu P:28487 | Keep | 2 | Review queue on the team home. |
| 2.13 | CS rotator per campaign with priority weights 1–10 and CS statistics | data_campaign:2475, P:11496 | Keep | 2 | Weighted selection in the donation transaction. |
| 2.14 | Per-campaign payment methods and bank accounts | `method_status`, `bank_account` | Keep | 4 | |
| 2.15 | Per-campaign unique-number setting | `unique_number_setting/value` | Keep | 3 | |
| 2.16 | Per-campaign form text, popup info on the form, additional info | `form_text`, `additional_info` | Keep | 3 | |
| 2.17 | Per-campaign Meta Pixel / Conversion API, GTM, TikTok pixel | `pixel_status`, `gtm_*`, `tiktok_*`, `metapixel_*` | Keep | 8 | Consent-aware, allowlisted. |
| 2.18 | Per-campaign social proof on/off, text, position | `socialproof*` | Keep | 8 | |
| 2.19 | Per-campaign fundraising on/off, texts, commission type/percent/fixed | `fundraiser_*` | Keep | 6 | |
| 2.20 | Per-campaign WhatsApp notification and messages, Wanotif sender device | `notification_status`, `wanotif_message*`, `wanotif_device` | Manual | 5 / 12 | Messages become task templates; device choice is phase 12. |
| 2.21 | Per-campaign follow-up on/off and text | `followup_status`, `followup_text` | Manual | 5 | |
| 2.22 | Allocation title (general/zakat/qurban), donor name label | `allocation_*`, `donatur_*` | Keep | 3 | |
| 2.23 | Custom home/back icon on the campaign page | `home_icon_url`, `back_icon_url` | Keep | 8 | |
| 2.24 | WhatsApp flying button (global `flying_button_*` and per campaign), external link button, text bubble | data_campaign labels, settings | Keep | 8 | |
| 2.26 | Hard-coded Baznas Jabar zakat referral link (`baznas_referral_code`) | `donasiaja-campaign.php:725` | Change | 8 | Site-specific; becomes the generic external link button (2.24). |
| 2.27 | Fundraiser count on the campaign page (`data_fundraiser_settings`) | `donasiaja-campaign.php:1564` | Keep | 6 | |
| 2.25 | Per-campaign menu type (tabs or list, `label_tab`) and read-more on the story (`readmore_description`) | settings | Keep | 2 | |

## 3. Donation forms

Eight variants rendered by `donasiaja-form.php` (5,049 lines); field `form_type`.

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 3.1 | Type 1: preset amounts, card layout (`opt_nominal`, label, "often chosen" flag) | form:1280 | Keep | 3 | |
| 3.2 | Type 2: preset amounts, list layout, optional icons (`icon_list_*`) | form:1497 | Keep | 3 | |
| 3.3 | Type 3: typed amount | form:1829 | Keep | 3 | |
| 3.4 | Type 4: zakat calculator (profesi, perusahaan, perdagangan, emas, maal, pertanian) incl. expense deduction, gold price, nisab | form:291, P:3861 | Keep | 3 | Agriculture is a calculator subtype (SPEC). Gold price per gram is a setting (`emas_per_gram`). |
| 3.5 | Type 5: package with quantity and unit (paket/orang/box/custom), max quantity (`max_package`) | P:3171, data_campaign:6942 | Keep | 3 | |
| 3.6 | Type 6: multiple packages (`opt_package2`) | P:3174 | Keep | 3 | |
| 3.7 | Type 7: qurban (animal type, share 1, 1/7, 1/9, 1/10, beneficiary names, image) | P:3177, data_campaign:4649 | Keep | 3 | |
| 3.8 | Type 8: zakat fitrah (`opt_zfitrah`) | form:1373 | Keep | 3 | |
| 3.9 | Type 9: admin option without public rendering | SPEC | Drop | 9 | Import exception, not a ninth form. |
| 3.10 | Minimum donation (global and per campaign) and maximum donation (`maximum_donate`) | `minimum_donate`, form:186 | Keep | 3 | |
| 3.11 | Additional fields and arithmetic formula (`additional_field`, `additional_formula`, `custom_field_setting`) | `dja_campaign` | Change | 3 | Only the legacy arithmetic subset, server-side; no `eval`. |
| 3.12 | Salutation field and custom salutation texts (`form_sapaan_setting`, `sapaan_text_*`) | settings | Keep | 3 | |
| 3.13 | Optional email and comment fields (`form_email_setting`, `form_comment_setting`) | settings | Keep | 3 | Email is a stored field only (no sending before phase 12). |
| 3.14 | Anonymous donation, anonymous label (`anonim_text`) | `anonim` | Keep | 3 | |
| 3.15 | Prayer/comment shown publicly | P:18340 | Keep | 2 | |
| 3.16 | Donation requires login (`donation_must_login`) | settings | Keep | 3 | |
| 3.17 | E-wallet minimum amounts (`ewallet_setting`, `ewallet_nominal`, `ewallet_nominal2`) | settings | Keep | 4 | Per-channel minimum. |
| 3.18 | Payment method order/grouping (`payment_mapping`) | settings, form | Keep | 4 | |
| 3.19 | Form text and "small title" texts | settings labels | Keep | 3 | |

## 4. Checkout and donation records

Submit: `djafunction_submit_donasi` P:6104 (about 2,270 lines). Table `dja_donate`.

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 4.1 | Create donation with invoice id, contact, amount, items, answers | P:6104 | Change | 3 | Idempotent, server-computed totals (DESIGN §4). |
| 4.2 | Unique number added to manual transfers (`unique_number_*`, `generate_kode_unik`) | P:16991 | Change | 3 | Transactional allocation, no random collisions. |
| 4.3 | CS assignment by rotator | P:6104 | Keep | 3 | |
| 4.4 | Referral attribution (`get_aff_user_id`) | P:6081 | Keep | 6 | |
| 4.5 | Device data (IP, OS, browser, mobile/desktop) | P:5850–5929 | Keep | 3 | Length-limited, private. |
| 4.6 | Six UTM fields | `utm_*` | Keep | 7 | |
| 4.7 | Proof-of-transfer upload and its review status | P:9268, P:9325 | Keep | 3 | Proof never settles a donation. |
| 4.8 | "Set payment" from the invoice page (switch method) | P:14510 | Keep | 3 / 4 | "Ganti cara bayar" in the prototype. |
| 4.9 | Payment expiry (`donate_expired_time`, `get_payment_expired`) | P:13507, P:24411 | Keep | 3 | Through the job core. |
| 4.10 | QRIS image generation (`generateQrisBase64`) | P:14126 | Keep | 4 | QR encoder dependency chosen in phase 0. |
| 4.11 | "Aamiin"/love reaction on prayers, with a per-device limit (`max_love`) | P:5951, `dja_love` | Keep | 2 | Rate-limited, not identity. |
| 4.12 | Amount in words on receipts (`angka_terbilang`) | P:25644 | Keep | 3 | |
| 4.13 | "Confirm to CS" WhatsApp button on the thank-you page, with its own number, text and message (`button_confirmation_*`) | `donasiaja-typ.php:960` | Keep | 3 | Prefilled `wa.me` link from the donor; no send by us. |

## 5. Donation management (internal)

Dashboard: `admin/f_donasiaja_dashboard.php` (7,649 lines); list `dja_get_data_donasi` P:18566.

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 5.1 | Donation list with filters and search | P:18566 | Keep | 3 | DataTable with facets. |
| 5.2 | Donation detail | P:8670 | Keep | 3 | Detail sheet. |
| 5.3 | Change payment status (waiting/paid) by admin | P:10285 | Change | 3 | One audited settlement; "back to waiting" is a reversal with a reason. |
| 5.4 | Paid status by CS allowed (`success_by_cs`), by campaign owner (`success_by_campaigner`) | settings | Change | 3 | CS only when allowed and assigned; campaign owner option drops (campaigns are internal). |
| 5.5 | Proof review queue and delete proof | P:9199, P:11459 | Keep | 3 | |
| 5.6 | Delete donation to trash, restore, empty trash | P:11127, P:11381, P:11305, P:11340, P:19761 | Keep | 3 | |
| 5.7 | Delete donation data permanently | P:12122 | Change | 3 | Administrator only, audited; financial events stay. |
| 5.8 | WhatsApp column in the list (`wa_column_setting`) | settings | Keep | 3 | Scoped by permission. |
| 5.9 | "My donations" for any logged-in user | `admin/f_donasiaja_mydonate.php`, P:10149 | Keep | 1 | Member area. |

## 6. Payments

Settings page tabs in `admin/f_donasiaja_settings.php`; callbacks in the router.

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 6.1 | Manual bank transfer accounts (bank, number, holder, method type) | settings `bank_account` | Keep | 3 | |
| 6.2 | Payment method catalogue (`dja_payment_list`: banks, VA, e-wallets, QRIS, retail) | dump | Change | 4 | Duitku channels only at first (QRIS, POP); the catalogue maps imported history and phase 13 providers, each checked against the provider's current docs. |
| 6.3 | iPaymu (VA, mode, key) and its callback `notify-ipaymu` | P:17380, router `notify-ipaymu` | Later | 13 | Callback authenticated or re-queried before settlement. |
| 6.4 | Tripay (prod/sandbox, QRIS) and `callback_tripay[_sandbox]` with signature header | P:17414, router | Later | 13 | |
| 6.5 | Midtrans (prod/sandbox) and `midtrans_handling[_sandbox]` | P:17501, router, `library/Midtrans/` | Later | 13 | No vendored SDK; verify signature / query status. |
| 6.6 | Flip (prod/sandbox, validation token, auto redirect, charge fee) and `callback_flip[_sandbox]` | P:17458, router | Later | 13 | |
| 6.7 | Remit Cepat (prod/sandbox, VA and QRIS callbacks) and `callback_remitcepat[_sandbox]` | P:17544, router, `library/RemitCepat/` | Later | 13 | |
| 6.8 | Moota mutation push `push_moota`, secret token, signature, date range | P:17604, router | Later | 13 | Exactly one candidate match or review (DESIGN §4). |
| 6.9 | Payment callback log and payment log tables | `dja_payment_callback`, `dja_payment_log` | Change | 4 | Redacted logs; legacy rows archived. |
| 6.10 | Payment error handling setting (`payment_error_handling`) | P:1185 | Keep | 4 | Exact behaviour to confirm in the Duitku slice. |
| 6.11 | Fee paid by donor or merchant (Flip charge fee, QRIS fee) | settings | Keep | 4 | Duitku fee payer; Flip's in phase 13. |
| 6.12 | Duitku: QRIS and POP (VA, e-wallet and other channels on Duitku's hosted page), signed callback, status check of overdue attempts | `usecase/event` | New | 4 | User decision 2026-11-22, modelled on `usecase/event`. IDR only; MYR campaigns use manual transfer. |
| 6.13 | Donations paid through the old gateways | `dja_donate` | Keep | 9 | Imported as history with the provider name; attempts still open at cutover are resolved on the old site (PLAN phase 11). |

## 7. Notifications and follow-ups

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 7.1 | WhatsApp notification on new donation (Wanotif, default and per-CS keys) | P:13566, P:14150 | Manual | 5 / 12 | CS task with prefilled message. |
| 7.2 | Payment success message (WhatsApp and email) | settings "Payment Success Message" | Manual | 5 / 12 | |
| 7.3 | Follow-up buttons 1–5 per donation with texts (`btn_followup`, `text_f2…f5`, flags `f0…f5`) | P:12565, `dja_donate` | Manual | 5 | Five stages kept; flags change when CS marks sent. |
| 7.4 | Automatic follow-up on a timer (`automatic_followup_settings`, `check_followup_time`) | P:12886, P:12652 | Manual | 5 / 12 | Produces tasks; automatic send is phase 12. |
| 7.5 | Daily follow-up scheduler (`daily_followup`) | P:13012 | Manual | 5 / 12 | |
| 7.6 | Custom follow-up scheduler: once/daily/weekly/monthly, target group/campaign/status, batch size, delay | P:13067, `dja_custom_followup_scheduler` | Manual | 5 / 12 | Occurrences create task batches. |
| 7.7 | Telegram alerts: new donation, manual confirmation | P:8459, settings | Manual | 5 / 12 | In-app alerts on the team home. |
| 7.8 | Email notification (recipient, subject, message, test send) | P:17721, P:8516 | Manual | 12 | Settings imported, unused until phase 12. |
| 7.9 | Test sends and Wanotif device status | P:8482, P:8543, P:8604 | Drop | 12 | Returns with the phase 12 senders. |
| 7.10 | Send a link to a donor (`djafunction_send_link`) | P:15352 | Manual | 5 | Invoice/receipt link as a compose task. |
| 7.11 | Fundraiser notices by WhatsApp/email (`fundraiser_wa_on`, `fundraiser_email_on`) | settings | Manual | 6 / 12 | |
| 7.12 | Template tokens for donor, payment, campaign, CS, referral, items | P:13566 | Keep | 5 | Allowlisted tokens, channel-escaped. |

## 8. Contacts and groups

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 8.1 | Contact groups: create, rename, delete group, delete members | P:21295, P:11227–11274, `dja_group_list` | Keep | 5 | |
| 8.2 | Group members (name, WhatsApp, salutation), edit | P:21349, `dja_group_data` | Keep | 5 | Normalized phone, consent/opt-out added. |
| 8.3 | Group import from spreadsheet (3-column template) | `admin/f_upload_excel_group.php`, P:11051, P:11109 | Change | 7 | By paste instead of file upload (user, 2026-11-22); legacy headers recognised. |

## 9. Accounts, profiles and verification

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 9.1 | Register with name, email, WhatsApp, password; registration on/off and texts | P:15157, `dja_register` | Change | 1 | WhatsApp number as login; email optional. |
| 9.2 | Register consent checkbox and info (`register_checkbox_*`) | settings | Keep | 1 | |
| 9.3 | Auto login after register | P:25445 | Keep | 1 | |
| 9.4 | Login by WhatsApp number (`user_bywa`) | settings | Keep | 0 / 1 | Becomes the only login identifier (DESIGN §2). |
| 9.5 | Check whether a WhatsApp number exists (`check_wa_exist`) | P:5732 | Change | 1 | Answers without disclosing whether an account exists. |
| 9.6 | Self-service reset by email link, reset log | P:15456, `dja_password_reset*` | Change | 1 / 12 | CS/administrator reset now; self-service in phase 12. |
| 9.7 | Change password, admin sets a user's password (`changepass_setting`) | P:18463, P:18529 | Keep | 1 | Starter forced-change on next login. |
| 9.8 | Profile: name, salutation, bio, address with province/city/district, photo, cover | P:16180, P:16368, P:18037 | Keep | 1 | |
| 9.9 | Indonesian region lookups from `wilayah.id` | P:24763–24988 | Keep | 1 | Kept (user, 2026-11-21). Called from the Worker, not the browser, with a short timeout and a cached response; if the API fails, the address can still be saved as free text. Stores names and codes, so a later API change does not break saved profiles. |
| 9.10 | Malaysian region list (`dja_wilayah_malaysia`) | dump | Keep | 1 | Static reference data. |
| 9.11 | Bank account on profile | P:16320 | Keep | 1 | Reauthentication to change. |
| 9.12 | Profile picture permission (`pp_setting`) | settings | Keep | 1 | |
| 9.13 | Personal verification: ID card, selfie with ID | P:16453, P:17760, P:17895 | Keep | 1 | Private documents; the condition for a fundraiser's payout (user, 2026-11-22). |
| 9.14 | Organization verification: chair, position, address, programs, profile, legal documents | P:17827, `dja_verification_details` | Drop | – | Not needed (user, 2026-11-22). Imported organization verification rows are archived (phase 9). |
| 9.15 | Verification review by admin, statuses (on review, verified user, verified organization, rejected) | P:16076, `dja_verification_status` | Change | 1 | Personal statuses only, plus banned; every decision but approval gives a reason the member sees. |
| 9.16 | Members page: list, add, edit, delete users, verification badge count | `admin/f_donasiaja_data_members.php`, P:15519, P:15757, P:15659 | Change | 1 | Starter users page plus domain profile; delete keeps financial history. |
| 9.17 | User types/roles: administrator, CS, donor (`dja_user_type`), campaigner | P:28429 | Change | 1 | Core admin/member plus domain staff/fundraiser permissions. |
| 9.18 | Deleted-user log (`dja_user_logs`) | dump | Archive | 9 | |
| 9.19 | Change name and WhatsApp (`update_name_whatsapp`) | P:15993 | Change | 1 | New number verified in reverse through `wa.me`. |
| 9.20 | Restrict media library to the user's own uploads | P:4993, P:5035 | Change | 2 | Replaced by the asset access checks. |

## 10. Fundraising (referrals)

Page: `admin/f_donasiaja_data_fundraising.php`. Shown only when `fundraiser_on` and the ULTIMATE license.

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 10.1 | Join as fundraiser for a campaign, referral code and link | P:8374, `dja_aff_code` | Keep | 6 | License gate drops. |
| 10.2 | Referral click tracking | `dja_aff_click` | Keep | 6 | |
| 10.3 | Commission per paid donation: percent or fixed, global and per campaign, per-user override (`user_commission_f`) | `dja_aff_submit`, settings | Keep | 6 | Snapshot per gift. |
| 10.4 | Fundraiser list on the campaign page | P:18268 | Keep | 6 | |
| 10.5 | Balance, minimum payout (`min_payout*`) | data_fundraising "Balance" | Keep | 6 | Ledger, not a counter. |
| 10.6 | Payout request ("cairkan sekarang") | P:10373 | Keep | 6 | Transactional reservation. |
| 10.7 | Payout queue: on process / paid, proof upload, delete payout | P:10606, P:10340, P:10544, P:22238 | Keep | 6 | Human bank transfer. |
| 10.8 | Fundraising settings and texts | P:10485 | Keep | 6 | |

## 11. Analytics and reports

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 11.1 | Dashboard totals | `admin/f_donasiaja_dashboard.php` | Keep | 7 | Per currency. |
| 11.2 | Analytics page: graph for all campaigns, success/waiting/total, closing ratio | `admin/f_donasiaja_analytics.php`, P:22487 | Change | 7 | Corrected average formula (DESIGN §6). |
| 11.3 | Device and UTM reports | analytics | Keep | 7 | Submission-based. |
| 11.4 | Per-campaign statistics | data_campaign "Statistic" | Keep | 7 | |
| 11.5 | Referral statistics (`get_aff_stat`) | P:24358 | Keep | 6 | |

## 12. Imports, exports and documents

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 12.1 | Donation import from spreadsheet (13-column template) | `admin/f_upload_excel_donasi.php`, P:11016, P:11091 | Change | 7 | By paste instead of file upload (user, 2026-11-22); legacy headers recognised; preview, dedupe, no live effects. |
| 12.2 | Donation export (30 fields) | `admin/f_download_excel.php`, P:10838, P:10896 | Keep | 7 | Formula-injection safe. |
| 12.3 | Printable receipt | see 1.13, 1.15 | Keep | 3 | Certificate dropped (1.14). |

## 13. Embeds and listings (shortcodes)

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 13.1 | Listing definitions: style (list/grid/slider/expandable), categories or chosen campaigns, show count, load more, button text, grid/mobile columns | `admin/f_donasiaja_data_shortcodes.php`, `dja_shortcode`, P:14982 | Change | 8 | Stored listing definitions and iframe snippets, no shortcode runtime. |
| 13.2 | Clone, edit, delete listing | P:14808, P:14911, P:14883 | Keep | 8 | |
| 13.3 | `[donasiaja show=…]` fragments: progress, total collected, donor count, donation count, campaign counts, user count, donor list, info/update list, full card/list, short form, my donations; `year`/`date` filters | P:1785 | Change | 8 | Equivalent render endpoints; known placements migrated. |
| 13.4 | `[donasiaja_campaign]` campaign card | P:3063 | Change | 8 | |
| 13.5 | `[donasiaja_socialproof]` popup | P:4219 | Change | 8 | Real paid donations only. |
| 13.6 | `[donasiaja_zakat]` wealth calculator | `library/f_additional_function.php` | Change | 8 | |
| 13.7 | "Derma"/"penderma" wording variants of fragments (MY locale) | P:1785 | Drop | – | Malay text not needed (15.3). |

## 14. Tracking and integrations

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 14.1 | Meta Pixel, events, "pixel only" mode, Conversion API with test event code | P:14269, settings | Keep | 8 | One event id for browser and server. |
| 14.2 | TikTok pixel | settings | Keep | 8 | |
| 14.3 | Google Tag Manager | settings | Keep | 8 | |
| 14.4 | Custom jQuery / JS snippet setting (`jquery_on`, `jquery_custom`) | P:1735 | Drop | – | Arbitrary script injection. |

## 15. Institution settings

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 15.1 | App name, logo, theme colour, main menu name, "powered by" toggle | P:17138, P:16520, P:16589 | Keep | 8 | |
| 15.2 | Currency IDR / MYR and country | P:16560 | Keep | 8 | Changing it never relabels history. |
| 15.3 | Language files Indonesian and Malay (`library/locale/id.php`, `my.php`, `f_translation_lang.php`) | library | Change | 8 | Indonesian only (user, 2026-11-21); the Malay texts drop. MYR stays a currency option (15.2). |
| 15.4 | Social proof global text, settings | P:17106 | Keep | 8 | |
| 15.5 | Form settings (two groups) | P:16629, P:16760 | Keep | 3 | |
| 15.6 | Payment instructions per method (`library/instructions.json`, `update_instruction`) | P:18499 | Keep | 4 | |
| 15.7 | WhatsApp CS contact number on public and error pages (`whatsapp_admin`) | `donasiaja-403.php:16`, settings | Keep | 3 | "Hubungi CS" link. |
| 15.8 | Timezone handling (`set_time_donasiaja`) | P:28356 | Change | 0 | Explicit installation timezone, UTC storage. |

## 16. Security and anti-spam

| # | Feature | Evidence | Disposition | Phase | Note |
|---|---|---|---|---|---|
| 16.1 | IP block list and whitelist; add, edit, delete, delete all | P:5211, P:9876, `dja_blocked_ip` | Keep | 8 | Table absent from the fresh export too (see 18): never populated on the live site. |
| 16.2 | WhatsApp number block list and whitelist | P:5318, P:9763, `dja_blocked_whatsapp` | Keep | 8 | Table absent from the fresh export too: never populated on the live site. |
| 16.3 | Spammer detection: max submissions per IP and per number (`max_input_ip`, `max_input_whatsapp`), block mode (`blokir_mode`), on/off (`form_spammer_setting`) | P:5606, P:5795 | Keep | 8 | Rate limits in `rowlessTables`. |
| 16.4 | Number variants 08/628 when matching | P:5525 | Keep | 1 | Normalization to `62…`. |
| 16.5 | Client-side dynamic captcha | settings "Dynamic Captcha" | Change | 8 | Server-verified Turnstile. |
| 16.6 | WhatsApp number validation through Wanotif | settings | Drop | 12 | Optional with phase 12. |

## 17. WordPress and vendor plumbing (removed)

| # | Feature | Evidence | Disposition | Phase |
|---|---|---|---|---|
| 17.1 | License activation, API keys, expiry checks, license tiers (ULTIMATE) | P:25112, P:28094, P:28161 | Drop | – |
| 17.2 | Plugin update checker | `admin/plugin-update-checker/` | Drop | – |
| 17.3 | Installer, "install later", DB update | P:16, P:164, P:1561 | Drop | – |
| 17.4 | Admin bar menu, admin menu, profile-menu removal, default admin page | P:24, P:28429, P:28052, P:28074 | Drop | – |
| 17.5 | Script/style enqueueing, jQuery switch, theme setup, favicon | P:1616–1773, P:28343 | Drop | – |
| 17.6 | cURL/system requirement check | P:25552 | Drop | – |
| 17.7 | Vendored libraries (Midtrans SDK, PhpSpreadsheet, TinyMCE, DataTables, ApexCharts, Select2, SweetAlert2, carousels) | `library/`, `admin/plugins/`, `assets/js/` | Drop | – |

## 18. Legacy tables

The installer creates 29 tables; the live database has 27 (confirmed again by the fresh export of 2026-11-22, `docs/donations/incoming/donasiaja-db.sql.gz`, kept out of git): `dja_blocked_ip` and `dja_blocked_whatsapp` were never created there, so their features never held data. The same export adds the WordPress core tables the earlier dump lacked (`users` 3 rows, `usermeta`, `options`, `posts`, `postmeta`); media files stay outside any SQL dump and remain a cutover prerequisite.

| Table | Target | Disposition |
|---|---|---|
| `dja_campaign`, `dja_campaign_update`, `dja_category` | campaigns, campaign_updates, categories | Migrate |
| `dja_donate` | donations, items, answers, money events | Migrate |
| `dja_donate_trash` | donations (trashed) | Migrate |
| `dja_love` | reactions | Migrate |
| `dja_users`, `dja_verification_details` | parties, verification | Migrate |
| `dja_verification_status`, `dja_user_type`, `dja_payment_list` | enums / reference data | Map, not imported as rows |
| `dja_aff_code`, `dja_aff_click`, `dja_aff_submit`, `dja_aff_payout` | fundraiser_links, referral_visits, commissions, payouts | Migrate |
| `dja_group_list`, `dja_group_data` | contact_groups, contacts | Migrate |
| `dja_custom_followup_scheduler` | schedules (paused on import) | Migrate |
| `dja_shortcode` | listing_definitions | Migrate |
| `dja_settings` | settings (see 19) | Map per key |
| `dja_wilayah_malaysia` | reference data | Migrate |
| `dja_payment_callback`, `dja_payment_log` | – | Archive |
| `dja_register` (pending sign-ups) | – | Archive |
| `dja_password_reset`, `dja_password_reset_log` | – | Archive, never reactivated |
| `dja_user_logs` (deleted users) | – | Archive |
| `dja_blocked_ip`, `dja_blocked_whatsapp` | blocked_identifiers | Nothing to migrate: the tables do not exist on the live site (fresh export 2026-11-22) |

## 19. Settings keys

The 2.2.5 installer defines 155 keys (P:842); the dump holds 128 of them plus `apikey_server2`. Every key is listed once below; values are not. Pages read settings by position in a query result (`$query_settings[23]`), so migration reads them by key, never by row order.

| Group | Keys | Disposition |
|---|---|---|
| Branding and layout | `app_name`, `logo_url`, `theme_color`, `main_menu_name`, `powered_by_setting`, `campaign_style`, `label_tab`, `readmore_description`, `icon_list_setting`, `icon_list_data` | Keep (8); `campaign_style` archived |
| Pages and auth | `page_login`, `page_register`, `page_donate`, `page_typ`, `login_setting`, `login_text`, `register_setting`, `register_text`, `register_checkbox_setting`, `register_checkbox_info`, `changepass_setting`, `user_bywa`, `pp_setting`, `donation_must_login` | Keep/Change (1); `login_setting` dropped |
| Form | `form_setting`, `form_text`, `form_email_setting`, `form_comment_setting`, `form_confirmation_setting`, `form_sapaan_setting`, `sapaan_text_setting`, `sapaan_text_custom`, `anonim_text`, `opt_nominal`, `max_package`, `minimum_donate`, `limitted_donation_button`, `emas_per_gram` | Keep (3) |
| Currency and money | `currency`, `unique_number_setting`, `unique_number_value` | Keep (3, 8) |
| Payments | `payment_setting`, `bank_account`, `payment_mapping`, `payment_error_handling`, `ewallet_setting`, `ewallet_nominal`, `ewallet_nominal2`, `success_by_cs`, `success_by_campaigner` | Keep (3, 4); `success_by_campaigner` dropped |
| iPaymu | `ipaymu_mode`, `ipaymu_va`, `ipaymu_apikey` | Later (13), secret |
| Tripay | `tripay_mode`, `tripay_apikey`, `tripay_privatekey`, `tripay_merchant`, `tripay_*_sandbox`, `tripay_qris` | Later (13), secret |
| Midtrans | `midtrans_mode`, `midtrans_serverkey`, `midtrans_clientkey`, `midtrans_merchant`, `midtrans_*_sandbox` | Later (13), secret |
| Flip | `flip_mode`, `flip_apikey`, `flip_validation_token`, `flip_*_sandbox`, `flip_redirect`, `flip_charge_fee` | Later (13), secret |
| Remit Cepat | `remitcepat_mode` (installer); the credential fields saved by P:17544 (`remitcepat_client`, `_partner`, `_private`, `_channel`, `_host`, `_user`, sandbox variants) are not separate rows in the dump | Later (13), secret; the fresh export of 2026-11-22 has no `remitcepat` row at all — the gateway was never configured on the live site |
| Moota | `moota_secret_token`, `moota_range`, `signature_moota` | Later (13), secret |
| Wanotif | `wanotif_url`, `wanotif_apikey`, `wanotif_apikey_cs`, `wanotif_on`, `wanotif_on_dashboard`, `wanotif_followup1_on` | Phase 12, imported unused |
| Telegram | `telegram_bot_token`, `telegram_send_to`, `telegram_on`, `telegram_manual_confirmation` | Phase 12, imported unused |
| Email | `email_send_to`, `email_on` | Phase 12, imported unused |
| Follow-up | `btn_followup`, `text_f2`…`text_f5`, `text_received_status`, `automatic_followup_settings`, `daily_followup` | Manual (5) |
| Fundraising | `fundraiser_on`, `fundraiser_text`, `fundraiser_button`, `fundraiser_commission_on`, `fundraiser_commission_type`, `fundraiser_commission_percent`, `fundraiser_commission_fixed`, `fundraiser_wa_on`, `fundraiser_email_on`, `min_payout_setting`, `min_payout` | Keep (6) |
| Social proof and reactions | `socialproof_text`, `socialproof_settings`, `max_love` | Keep (8, 2) |
| Tracking | `fb_pixel`, `fb_event`, `metapixel_only`, `metapixel_convertion`, `metapixel_convertion_data`, `tiktok_pixel`, `gtm_id` | Keep (8) |
| Campaign admin | `campaign_setting`, `del_campaign_setting`, `wa_column_setting` | Keep/Change (2, 3) |
| In the installer, not in the dump | `baznas_referral_code`, `blokir_mode`, `button_confirmation_message`, `button_confirmation_setting`, `button_confirmation_text`, `button_confirmation_wa_settings`, `button_confirmation_whatsapp`, `data_fundraiser_settings`, `email_success_message`, `flying_button_bubble_text`, `flying_button_message`, `flying_button_number`, `flying_button_page_settings`, `flying_button_settings`, `form_captcha_setting`, `form_check_wa_setting`, `form_spammer_setting`, `fundraiser_email_text`, `fundraiser_wa_text`, `max_input_ip`, `max_input_whatsapp`, `maximum_donate`, `remitcepat_mode`, `text_f1`, `text_received`, `wanotif_message`, `wanotif_message2`, `whatsapp_admin` | Disposition of their feature row (2.24, 2.26, 2.27, 3.10, 4.13, 7.x, 15.7, 16.3, 16.5, 16.6); the fresh export of 2026-11-22 confirms none of the 27 exists on the live site, so the plugin defaults apply and there is nothing to migrate |
| Vendor and plumbing | `apikey_local`, `apikey_server`, `apikey_server2`, `donasiaja`, `jquery_on`, `jquery_custom` | Drop, archived |

## 20. Legacy security findings (not to carry over)

Observed in static reading only; not exercised against the live site.

- Every AJAX action is also registered for anonymous visitors (`wp_ajax_nopriv_*`), including settings updates, user deletion and payout status changes. Some handlers check capabilities inside (`djafunction_delete_usernya` checks `manage_options`); others check only that someone is logged in (`djafunction_update_payment_settings`, whose check `$id_login!='' || $id_login!=null` is always true), and `djafunction_update_status_payment` (P:10606) shows no check in its opening lines.
- No AJAX handler verifies a nonce (no `check_ajax_referer` or `wp_verify_nonce` in the plugin file).
- A URL route can rewrite the license row (1.18).
- Invoice pages are reachable by predictable invoice number (1.6).
- Region lookups call a third-party API from the browser page at request time; the rebuild keeps the API but calls it from the Worker with a timeout and a free-text fallback (9.9).

The rebuild answers each with the authorization, capability-link and settlement rules of DESIGN §2, §4 and §6.

## Open points for the user

Answered 2026-11-21: regions keep the `wilayah.id` API (9.9); Indonesian only (15.3); no certificate at first (1.14); no language path prefixes (1.17). Migration stays: one existing DonasiAja site has data to move (phase 9). Answered 2026-11-22: payments start with manual transfer and Duitku only; the six legacy providers and Moota are optional phase 13 (6.3–6.8, 6.12). Answered 2026-11-22 by the fresh export (`docs/donations/incoming/donasiaja-db.sql.gz`, kept out of git): the blocked-list tables, Remit Cepat credentials and the 27 installer-only settings keys do not exist on the live site, so there is nothing to migrate for them; WordPress users, options and posts are now in the dump (media files are not — still a cutover prerequisite).

1. ~~**Missing data:** the blocked-list tables, Remit Cepat credentials (needed only for phase 13) and 27 newer settings keys are not in the dump; a fresh export is needed before migration (already a phase 9 prerequisite).~~ Resolved 2026-11-22 (above): the data never existed on the live site.
2. **`payment_error_handling` (6.10):** its exact effect is not clear from a static read; the fresh export shows the live value is `'0'` (the default). Confirm the meaning of the non-default value in the provider slice or from the live settings page.

# Asset Management — Product Specification

Status: research-backed draft; recorded for future execution, not approved for implementation.
Research date: 2026-11-15.
Reference: [Inventa usage guide](https://www.inventa.id/panduan-manajemen-aset/).
Deliverable: requirements only. No application implementation, deployment, migration, or dependency changes are authorized by this document.

## 1. Purpose and evidence boundaries

Build a web application that records an organization's assets, identifies where they are and who is responsible for them, preserves movement history, records associated income and expenses, and supports asset retirement, printable asset cards, and QR labels.

The intended outcome is an answer to four operational questions: what assets do we own, where are they, who holds them, and what has happened to them?

Evidence labels used throughout:
- **Observed:** explicitly stated in the public guide or legible in its illustrations.
- **Proposed:** recommended target behavior, not a claim about Inventa or an approved user decision.
- **Open:** requires a product decision before the affected implementation starts.

All 12 linked guide chapters were navigated using ego-browser in the user's main browser space. Five linked illustrations were additionally inspected: asset creation, history, deactivation, QR printing, and settings. No authenticated application session, real submission, account creation, payment, PDF generation, QR scan, or export was exercised. Documentation screenshots are examples, not proof of current runtime behavior. Several image paths date to 2023; current application parity is unverified.

The scope decision is to document the entire guide rather than silently reduce it to an MVP. Proposed safeguards and unresolved commercial features remain distinguishable from observed functionality. This is not a visual clone or permission to reuse Inventa branding or proprietary content.

## 2. Users and scope

### Intended users

- Asset administrator: maintains master data, asset records, financial entries, movements, and retirement records.
- Organizational owner: manages organizational identity and application settings.
- Asset reader: looks up inventory and historical information without modifying it.
- QR visitor: scans a physical label and sees only explicitly permitted asset information.

These are **proposed responsibilities**, not verified Inventa roles. A person responsible for an asset is a master-data record; they do not automatically need a login.

### Full functional coverage

1. Active and inactive inventory, search, sorting, grouping, and XLSX export.
2. Two-level asset categories and the other four master-data types.
3. Asset registration, details, editing, deletion, photo, and attachments.
4. Initial assignment and chronological location/custodian history.
5. Per-asset income and expense tracking and summaries.
6. Deactivation and reactivation without losing the asset's history.
7. Downloadable asset-card PDF.
8. Individual QR download, bulk A4 label printing, and configurable scan disclosure.
9. Asset-code templates and label-text settings.
10. Profile, identity, verified contact information, and the subscription/invoice capability described in the guide.

### Not implied by the source or included by default

Procurement approvals, purchase orders, supplier payments, stock sales, warehouse replenishment, automated maintenance scheduling, reservation/loan workflows, GPS/IoT tracking, native mobile apps, offline synchronization, SSO, accounting integrations, tax depreciation compliance, and import from XLSX are not specified. Export is observed; import is not. Add these only through an explicit scope change.

A portfolio dashboard is not required by the guide. Financial summaries are per asset unless expanded deliberately. SaaS monetization remains recorded in scope as a conditional business capability, not silently discarded or assumed necessary.

## 3. Organization, access, and information protection

**Open:** single organization per deployment versus multiple independent organizations. Recommended starting product assumption: one organization per deployment, potentially with several authorized users. Multiple physical locations are master data, not separate organizations. Reopen if this will be sold as a shared SaaS service.

**Proposed permission baseline:**

| Capability | Owner | Administrator | Reader | QR visitor |
|---|---|---|---|---|
| Read full authorized inventory/history | Yes | Yes | Yes | No |
| Maintain assets, master data, history, finances | Yes | Yes | No | No |
| Deactivate/reactivate | Yes | Yes | No | No |
| Permanently delete an asset | Yes | No by default | No | No |
| Export inventory and asset-card PDF | Yes | Yes | Yes, if granted | No |
| Change organization/disclosure settings | Yes | No by default | No | No |
| See public scan fields | Yes | Yes | Yes | Only enabled fields |
| Manage account billing | Yes | No | No | No |

The permission model requires confirmation; do not implement this table as an already approved requirement. Every protected operation must enforce authorization beyond hiding controls. If multi-organization is chosen, all assets, files, master data, exports, settings, and financial records must be isolated by organization.

**Proposed QR default:** deny disclosure until the owner selects a public field set. Never expose invoices, financial entries, contact details, or attachments merely because someone knows the QR URL. An asset identifier is not an authorization grant.

## 4. Navigation and screens

| Area | Required user-facing content |
|---|---|
| Assets / Active | Active inventory, search/filter/sort/group controls, add asset, export, open detail |
| Assets / Inactive | Retired inventory, retirement reason/date, detail, authorized reactivation |
| Asset / New and Edit | General, detail, purchase, depreciation input, photo, attachments, notes |
| Asset / Detail | Identity, photo/QR, purchase data, valuation, history, finances, status, allowed actions |
| Data | Categories, brands, stores/distributors, responsible people, locations |
| Print QR | Asset selection, duplicate label copies, print queue, label size, PDF output |
| Settings | Code template, three label-text lines, scan-field visibility and history visibility |
| Profile | Personal and organizational identity, contact verification, applicable subscription/invoices |
| QR landing | Mobile-friendly permitted asset fields or a safe unavailable/private state |

**Proposed UX:** desktop tables and mobile-readable lists; explicit labels on destructive/status actions rather than unexplained icons. Detail sections may use tabs without copying the source's precise layout. Search returning zero results differs from an empty inventory. Loading, access denied, failed upload, failed download, unsaved changes, and inactive read-only states must be understandable. UI and API error messages are Indonesian; code and documentation remain English.

## 5. Conceptual data model

These are information requirements, not a database schema or implementation mandate.

| Record | Information to remember | Relationships and notes |
|---|---|---|
| Organization | Name, address, identity/contact details, settings | Organizational boundary if applicable |
| Account | Name, login email, verification state, WhatsApp/contact details and verification if enabled, access rights | Distinct from asset custodian |
| Category | Name, optional parent | Exactly two levels: main and subcategory |
| Brand | Display name | Referenced by asset |
| Store/distributor | Display name | Referenced by purchase information |
| Responsible person | Display name; additional contact information only if needed | Referenced by history, not necessarily an account |
| Location | Display name; optional descriptive information | Referenced by history |
| Asset | Name, human asset code, stable system identity, category, brand, type, manufacturer, serial/production code, production year, description, additional notes, status | Owns history, files, financial entries and status events |
| Purchase details | Purchase date, store/distributor, invoice number, quantity, unit price, calculated total | One set per asset record in the reference model |
| Valuation inputs | Economic life, purchase basis; any agreed residual value/start-date policy | Display age, monthly depreciation and current value after policy approval |
| Asset file | Original name, type, size, main-photo versus attachment designation | One main photo, up to five attachments |
| Assignment history | Effective date, responsible person, location, condition %, completeness %, notes | Multiple entries per asset; initial entry required |
| Financial entry | Transaction date, income/expense type, amount, description | Multiple entries per asset; exact source form fields not inspected |
| Status event | Deactivate/reactivate action, effective date, reason, notes, acting account/time | Proposed preservation of each transition, not just latest status |
| Settings | Code template, label text choices, public field choices and history mode | Changes affect behavior described below |
| Subscription/invoice | Plan/term, expiry, renewal/payment state, invoice reference/download | Conditional commercial scope; provider and billing rules undecided |

**Proposed integrity:** referenced brands, distributors, custodians, and locations are archived or deletion is blocked while referenced; past history must not disappear. Source specifies category deletion behavior separately. Rename behavior must preserve a comprehensible history; whether to display historical names or current master names is open.

## 6. Functional requirements and acceptance

### F01 — Inventory and discovery

**Observed [S1, S10]:** active and inactive inventories; search, sorting, grouping by master data; XLSX asset-data export. Active means still part of organizational wealth and tracked. Inactive includes sold, discarded, lost, or donated assets.

**Target requirements:**
- Clearly separate active and inactive assets; allow opening full details from each.
- Search by name and asset code; propose serial-number search as an explicit extension.
- Filter using category/subcategory, brand, distributor, current responsible person, and current location. Custodian/location filters must use effective current assignment, not any historical match.
- Offer deterministic sorting and grouping; show uncategorized assets explicitly.
- State whether export represents the current filtered result or all records. Proposed default: current filter and status, with scope shown before download.
- Export useful identity, purchase, current assignment, category and status fields. Include inactive reason/date when applicable. Do not call a flat export a complete restorable backup.
- Keep bulk downloads subject to the same access boundaries as on-screen records.

**Acceptance:** assets with identical names remain distinguishable by identity/code; combined filters return only matching assets; resetting filters restores the unfiltered status view; XLSX contains the declared rows and opens successfully; spreadsheet-interpreted values cannot execute formulas from untrusted text.

### F02 — Categories

**Observed [S2]:** unlimited user-created categories with main/subcategory depth only. Deleting a subcategory moves its assets to the parent. Deleting a main category leaves its assets uncategorized.

**Target requirements:** create, rename, list, and delete categories; never permit a third level or cycles. Warn about affected assets before deletion. Category removal must not remove assets, history, finances, or files.

**Open:** when a main category containing subcategories is deleted, should children be deleted and all descendant assets become uncategorized? Proposed answer: yes, with an affected-descendant preview and confirmation. This descendant rule is not explicit in the source. Duplicate-name rules also need agreement; proposed uniqueness among siblings, ignoring surrounding whitespace/case.

**Acceptance:** deleting a subcategory moves its assets to the former parent; deleting an empty category does not touch other records; unauthorized or canceled deletion changes nothing; third-level creation is rejected.

### F03 — Other master data

**Observed [S10]:** brands, stores/distributors, responsible people, and locations support asset classification and lookup. The guide does not establish their complete CRUD forms or deletion rules.

**Proposed:** list, create, rename, archive, and search each type; archived values remain legible in existing records but unavailable for new selections. Allow opening a filtered inventory for a selected master record. Never create duplicate master records silently during asset entry.

**Acceptance:** a location/custodian lookup reflects current assignment; renaming or archiving a referenced record does not orphan historical assets; asset input can select existing values consistently.

### F04 — Create an asset

**Observed [S3 and asset-form illustration]:**

| Group | Fields | Required according to source |
|---|---|---|
| General | Name, asset code, category | Name; category may be uncategorized |
| Detail | Brand, type, manufacturer, serial/production code, production year, description | Brand |
| Purchase | Date, store/distributor, invoice number, quantity, unit price, calculated total | Date, store/distributor, quantity, unit price |
| Valuation | Economic life in years, monthly depreciation display | Economic life |
| Media | Main photo, attachments | Optional |
| Notes | Additional information | Optional |

The source shows “Simpan & Tambah Riwayat”, followed by initial responsibility/location entry and “Simpan”. Asset creation is complete after initial history.

**Proposed target behavior:**
- Validate required fields before save; preserve inputs when validation or upload fails.
- Quantity is a positive whole number; price is nonnegative; economic life is positive. Monetary amounts use an agreed currency and precision; recommend IDR initially.
- Calculate purchase total from quantity and unit price; do not require a separately typed total.
- Generate a unique human code from the configured template while retaining a stable system identity for QR and links.
- Initial history requires effective date, responsible person, and location; condition/completeness and notes are described under F07.
- If the user leaves the second step, do not silently present the asset as fully assigned. Choose atomic two-step completion or an explicit resumable incomplete state before implementation; no undocumented orphan state.

**Important open modeling choice:** the source permits quantity greater than one but shows one custodian/location history per record. Proposed compatibility rule: a record represents a homogeneous lot whose units move together. Units needing independent location, retirement, or QR tracking must be separate asset records. Lot splitting/partial retirement is not specified and must not be improvised.

**Acceptance:** missing mandatory inputs prevent completion; total updates correctly; a double submission does not create two assets; concurrent creations cannot receive the same generated code; completing initial history makes the asset appear with the correct current custodian/location.

### F05 — Photo and attachments

**Observed [S3]:**
- Main photo: one file, maximum 5 MB, JPG/JPEG/PNG/GIF.
- Attachments: maximum five files, each maximum 10 MB.
- Attachment formats: JPG/JPEG/PNG/GIF, DOC/DOCX, XLS/XLSX, PPT/PPTX, PDF, ZIP.
- Additional photos can be attachments; users may combine more than five documents into a ZIP/PDF externally.

**Proposed:** define MB consistently in the UI and upload boundary; validate actual file type as well as extension; treat office/ZIP files as downloads rather than trusted executable content. Replacing a main photo or removing an attachment requires explicit user action. Upload failure must not erase saved data or lose the existing photo. Files are private unless disclosure is explicitly authorized.

**Acceptance:** a sixth attachment is rejected; an oversized or disallowed file receives an Indonesian explanation; another unauthorized account cannot retrieve a private file by URL; a failed replacement leaves the old photo usable. Compression extraction and in-browser Office editing are not required.

### F06 — Detail, editing, and permanent deletion

**Observed [S4]:** open detail from inventory, edit asset fields, save changes. Permanent deletion removes the asset and all its history. Physical sale, donation, loss, or disposal should use deactivation instead of deletion.

**Proposed:** prominently distinguish “Nonaktifkan” from “Hapus permanen”. Deletion confirmation identifies the asset and warns that history, financial records, and files will be removed; recommend owner-only deletion. Clarify legal retention requirements before allowing deletion of financially significant records. A deletion must not affect another asset or shared master data. Expired/stale edits must not silently overwrite newer changes.

**Acceptance:** edit updates only the selected active asset; cancel preserves it; deactivation does not delete history; permanent deletion removes private retrieval paths and invalidates the QR landing safely. Exact retention/backup purge timing is open and must not be described as instantaneous unless guaranteed.

### F07 — Assignment and movement history

**Observed [S5 and history illustration]:** append a history entry when custodian/location changes; keep previous entries. Correct mistaken history through edit/delete. Fields: effective date, responsible person, location, condition percentage, completeness percentage, notes. Date and responsible person are starred in the inspected example; initial creation text additionally requires location.

**Proposed:** require date, custodian, and location for all movement entries; condition and completeness range from 0 to 100. Distinguish business effective date from recorded-at time and actor. Derive current assignment from the latest effective entry with a deterministic tie rule. Backdated insertion must not automatically become current. Future-dated entries are rejected unless scheduled transfers are explicitly added. Reject deletion of the only initial assignment or provide an explicit correction flow that preserves a valid assignment.

Editing/deleting a latest entry must recompute current assignment and all filters/exports. Preserve an audit record for corrections if auditability is required; the user-facing movement list and security audit are distinct concepts.

**Acceptance:** A-to-B movement retains both entries and shows B as current; inserting an earlier event leaves B current; correcting/removing the latest entry updates current state consistently; condition outside 0–100 is rejected; inactive assets reject history changes.

### F08 — Financial records

**Observed [S6]:** per-asset income and expenses, examples including repair and tax; automatic totals and comparison; entries can be edited/deleted.

**Proposed minimum form:** date, income/expense direction, positive amount, description. Show total income, total expense, and net (income minus expense), clearly separated from acquisition cost and depreciation. Empty lists show zeros, not an error. Correction/deletion updates totals immediately. Financial entries are not automatically assumed to change asset book value or represent double-entry accounting.

**Open:** whether purchase is automatically recorded as an expense; whether disposal proceeds create income; whether inactive assets permit financial corrections or later settlement. Recommend explicit acquisition display without auto-posting, no automatic disposal posting, and read-only inactive finances pending reactivation, until a business policy is approved. These recommendations are not source facts.

**Acceptance:** income 1,000,000 and expense 250,000 yield net 750,000; editing expense to 400,000 yields net 600,000; deleting the income yields net -400,000; unauthorized access and wrong-asset operations are rejected.

### F09 — Valuation and depreciation

**Observed [S3, settings illustration]:** economic life input, monthly depreciation, asset age, and current asset value are represented. The guide does not define calculation method, residual value, start-date convention, rounding, or financial-policy compliance.

**Proposed policy for review, not approved accounting behavior:** straight-line monthly depreciation over economic life, zero residual value unless a residual-value feature is requested, bounded at zero, with purchase total as the acquisition basis. Before implementation, lock the first depreciable month, partial-month handling, display-as-of date/timezone, precision, and effects of purchase-date/price edits and inactive periods.

**Acceptance after policy approval:** a known fixture has agreed values before the start, during its life, at expiry, and after expiry; value never falls below the agreed residual floor; invalid economic life cannot cause division-by-zero; financial entry edits do not silently change depreciation basis. Do not market this as tax-compliant accounting without separate validation.

### F10 — Deactivation and reactivation

**Observed [S7 and dialog illustration]:** an active asset can become inactive with required date and reason, plus optional notes. Reasons described across the guide: sold, discarded, lost, donated. Inactive assets are listed separately and cannot be edited or given new history. They can be reactivated and edited again.

**Proposed:** preserve identity, files, assignment history, and finances through status changes; visibly show inactive reason/date. Require confirmation for reactivation and retain prior status events. Changing status does not automatically create accounting entries or reset purchase date/asset code. Apply restrictions server-side, including attempts made from stale open tabs.

**Acceptance:** deactivate moves the asset between inventories without deleting related records; inactive edit/history attempts fail without partial changes; reactivate restores editing with the same identity and original history; repeated status submission does not create duplicate transitions.

### F11 — Asset-card PDF

**Observed [S8]:** downloadable PDF for each active asset, usable as an offline archive or asset handover record. Exact PDF fields and signature layout are not established.

**Proposed content:** organizational identity, asset identity and code, photo, category, purchase summary, valuation as-of date if enabled, current responsible person/location, chronological movement history, generated-at date, and QR. Financial details require explicit permission rather than inclusion by default. Signature blocks are open, not inferred from “berita acara”. Inactive PDF support is an explicit extension requiring approval.

**Acceptance:** a real PDF opens, uses readable text, preserves long names and multiple history pages, identifies the correct asset, and contains no unauthorized fields. Download failure leaves the asset unchanged.

### F12 — Individual QR and scan landing

**Observed [S9, S11]:** each asset gets a QR automatically; clicking its image downloads it; smartphone scan opens an asset page; displayed scan information is configurable.

**Proposed:** encode a stable HTTPS asset-view link, not a mutable human code or a bundle of private data. Maintain link validity through renaming, movement, and reactivation. Show a safe unavailable result for deleted/unknown assets. Clearly mark inactive status when disclosed. A scan page is mobile-readable and does not require a native application.

**Observed disclosure controls in settings illustration:**
- General: name, category, asset code, system code, additional notes, photo, attachments, active/inactive status.
- Inactive: date, reason, notes.
- Detail: brand, type, manufacturer, serial/production code, production year, description.
- Purchase: date, distributor, invoice number, quantity, unit price, total.
- Valuation: economic life, monthly depreciation, asset age, current value.
- History mode: latest only, all history, or hidden.
- Visible history fields: date, custodian, location, condition, completeness, notes.

These controls are source evidence of configurability, not endorsement of making sensitive fields public. Proposed default excludes file downloads, invoice information, monetary values, custodian identity, and precise location. Preview the visitor view before saving settings.

**Acceptance:** decoding the downloaded QR produces the correct stable link; hidden fields are absent from visitor responses and file access, not just CSS; latest-only mode excludes older history; all-history/hidden modes behave as configured; renaming does not break an existing label.

### F13 — Bulk QR label printing

**Observed [S9 and printing illustration]:** select assets using category/name search, add them to a print queue, allow multiple labels for the same asset, remove queue entries, choose label size, generate an A4 PDF. The illustrated medium option is 39 × 51 mm; other dimensions were not inspected. A4 is 210 × 297 mm.

Each label has three configurable text fields: title, first line, second line. The settings illustration shows organization name, asset name, and asset code as example choices. Its help text says long label text is cut beyond 25 characters; whether to retain this limit is open.

**Proposed:** show number of copies and preview, disable empty-queue generation, support page overflow, retain queue after generation failure, preserve physical label dimensions at 100% print scale. Confirm printer margins and sticker stock before locking templates. Do not invent supported label sizes.

**Acceptance:** selecting the same asset three times produces three labels; removing one leaves two; labels across multiple pages do not overlap/cut off; printed QR remains scannable; invalid label dimensions cannot produce a broken PDF.

### F14 — Code-template and presentation settings

**Observed [S11 and settings illustration]:** unique increasing asset numbers; template applies to newly entered assets, not existing ones. Illustration documents tokens `[nomor]`, `[tanggal]`, `[bulan-angka]`, `[bulan-romawi]`, `[tahun]`; example template `[nomor]/INV/[tahun]`. Date is day 01–31, numeric month 01–12, Roman month I–XII. Number is described as the count/order of assets ever entered, not the current active count.

**Proposed:** preview the next code, reject unknown tokens, preserve old codes and QR links when settings change. A delete or retirement must not cause code reuse. Confirm whether manually overridden codes are permitted, number padding, reset policy, and creation-date timezone. Recommended no annual reset without explicit sequence scope. Uniqueness is required even when a custom template omits a sequence.

Label and scan settings require save/cancel behavior, saved-state feedback, and clear separation between public disclosure and print-only text. A template-setting change must not retroactively renumber records.

**Acceptance:** a template change affects the next new asset only; unsupported token gives an error; two simultaneous creations remain distinct; deleting an asset does not recycle its old code; scan-setting changes affect the visitor page without reprinting stable QR links.

### F15 — Profile, verification, subscription, and invoices

**Observed [S12]:** edit identity such as name, company, address; login email and WhatsApp verification; subscription renewal and payment invoice downloads. Verification helps account recovery. The source text repeats “email”; do not infer undocumented password-change fields or verification protocols from that typo.

**Proposed account baseline:** profile edit, protected login-contact change, verification status, recovery that does not disclose account existence, and no privilege escalation via profile fields. Use existing starter authentication where suitable after inspection; do not assume WhatsApp delivery is already available.

**Conditional commercial requirements:** if subscription billing is chosen, show active term/expiry and renewal status, initiate renewal, display payment result, and download an authorized invoice. Never make commercial state depend on a browser-only success screen. Provider, currency/tax requirements, plans, grace period, expiry behavior, refund rules, and invoice numbering are all open. If internal deployment is chosen instead, explicitly approve removal of billing/renewal rather than claiming complete commercial parity.

**Acceptance:** a user cannot edit another user's identity or invoices; email/WhatsApp changes do not gain verified status without verification; failed renewal does not extend access; repeated payment notifications cannot duplicate renewal; expired subscriptions do not destroy recorded assets. Provider-dependent scenarios are not implementation-ready until the business choice is locked.

## 7. Cross-cutting acceptance and quality

These are proposed target requirements, not claims about source behavior.

- **Data integrity:** no half-applied asset creation, status change, category reassignment, or deletion. Prevent silent lost updates from concurrent editors.
- **Privacy/security:** enforce permissions for every record, file, export, PDF, and QR disclosure. Validate user-provided data and uploaded files. Do not log private file contents or credentials.
- **Accessibility:** keyboard-operable controls, labeled inputs, readable focus states, errors associated with fields, confirmation dialogs that can be canceled, status not indicated by color alone.
- **Localization:** Indonesian UI/errors; dates and IDR formatting follow a declared locale/timezone. Stored business dates must not shift unexpectedly across timezones.
- **Failure behavior:** failed save preserves the form; failed downloads do not mutate data; repeated submissions do not duplicate business operations; unavailable master references produce actionable messages.
- **History consistency:** detail, inventory, filters, exports, QR visitor page, and PDFs agree on status and current assignment.
- **Performance:** paginate/search large inventories and generate large exports/print batches without browser freezes. Dataset size, concurrent users, maximum batch, and latency targets must be agreed before performance acceptance; no invented benchmark is promised.
- **Backup/recovery:** XLSX is a portable inventory export, not proof of recovery. Before production, define recovery ownership, retention, attachment coverage, and a demonstrated restore procedure. Reuse repository backup functionality only after verifying its actual coverage.
- **Auditability:** decide whether immutable correction/status audit is required and its retention. Editable business history alone must not be described as tamper-proof audit.

## 8. End-to-end acceptance scenarios

| ID | Scenario | Observable pass condition |
|---|---|---|
| E01 | Create category, masters, asset and initial assignment | Active inventory shows correct identity, total, custodian and location |
| E02 | Move asset and insert earlier history | Old history remains; current assignment is the latest effective valid entry |
| E03 | Correct/remove latest movement | Detail, filters, export and QR agree on the resulting current assignment |
| E04 | Add/edit/delete income and expense | Totals/net match F08 and never mix silently with purchase valuation |
| E05 | Deactivate and attempt stale edit | Asset is inactive; write is denied; related records remain unchanged |
| E06 | Reactivate | Same asset identity, QR and history; editing is available again |
| E07 | Delete category with assets | Reclassification follows approved parent/child policy; no assets are lost |
| E08 | Upload valid/invalid/too many files | Valid files retained; invalid additions rejected without data loss |
| E09 | Export filtered inventory and print asset card | Real XLSX/PDF opens and represents the declared scope and permissions |
| E10 | Print duplicate QR labels and scan an old label after rename | Correct copy count, readable layout, stable link and authorized disclosure |
| E11 | Test anonymous/reader/other-organization access | No unauthorized record, file, export, financial or private QR data leaks |
| E12 | Change template; create concurrently; delete and recreate | No existing-code change, collision or deleted-code reuse |
| E13 | Interrupt create/save/status workflow | No duplicate or silently half-complete operational record |
| E14 | Verify account and renew subscription if enabled | Verification is genuine; payment/renewal/invoice authorization is correct |
| E15 | Keyboard and small-screen operation | Core creation, lookup, movement, confirmation and scan flows are usable |

Regression axis: modifications must not break existing starter authentication, settings, backup/restore, ownership isolation, or application navigation. Validate their actual contracts when implementing, not merely their names.

## 9. Decisions that remain open before execution

| Decision | Recommended direction | Must be resolved before |
|---|---|---|
| Internal application or paid SaaS | Internal single-organization deployment unless commercialization is intended | Organization/account foundations |
| Roles and user invitation | Explicit owner/admin/reader permissions; custodians separate | Authorization implementation |
| Quantity/individual tracking | Homogeneous lots only; separate records for independent movement | Asset data model |
| Incomplete initial assignment | Atomic completion or explicitly resumable incomplete state | Asset creation |
| Category-parent deletion | Remove descendants, make all affected assets uncategorized, with preview | Category deletion |
| Master rename/history naming | Preserve understandable historical identity; confirm display policy | Master/history implementation |
| Valuation conventions | Straight-line proposal, with agreed timing/rounding | Valuation output |
| Financial behavior while inactive | Read-only until reactivation unless settlement is needed | Financial/status rules |
| Purchase/disposal auto-posting | No automatic entries by default | Financial totals |
| QR anonymous access and allowed fields | Private by default; explicit disclosure preview | QR endpoints |
| Permanent deletion and retention | Restricted deletion; documented backup/file retention | Delete/recovery implementation |
| Code overrides/reset/padding/timezone | No reuse/reset by default; preview | Code generation |
| Label stock/sizes/25-character truncation | Verify physical paper; do not assume screenshot options | Print templates |
| PDF content/signatures/inactive support | Active asset card with explicit field policy | PDF output |
| Email/WhatsApp/payment providers | Use only services required by approved scope | Integrations |
| Data volumes/performance/recovery targets | Establish representative dataset and recovery objective | Production acceptance |

This register is intentional: the document is comprehensive research and a reviewable target, not a false claim that all requirements were approved. Do not turn recommendations into implementation instructions without resolving the applicable decision.

## 10. Proposed delivery sequence for later

This is sequencing guidance, not a technical implementation plan or authorization to code.

| Stage | User-visible delivery | Exit condition |
|---|---|---|
| 0 — Product decisions | Approved organization, permissions, lot model, valuation, QR privacy, commercial scope | Relevant open decisions signed off |
| 1 — Inventory foundation | Masters, categories, asset creation/detail/edit, initial history, private files | E01, E07, E08 and initial E11 pass |
| 2 — Lifecycle | Movement correction, deactivation/reactivation, protected deletion | E02, E03, E05, E06, E13 pass |
| 3 — Finance and valuation | Income/expense records and approved valuation displays | E04 plus approved valuation fixtures pass |
| 4 — Documents and QR | XLSX, asset-card PDF, QR landing, labels, settings | E09, E10, E12 and full disclosure E11 pass |
| 5 — Account/commercial and release | Profile/verification; billing only if approved; recovery/accessibility/performance validation | E14 if applicable, E15 and release criteria pass |

Every stage must preserve earlier acceptance scenarios. No standalone scaffolding, fake PDF/export, placeholder payment, or unprotected scan page qualifies as completed delivery. When execution is requested, produce a technical plan for the approved stage and inspect the then-current repository first.

## 11. Repository context for future implementation

Observed from `package.json`: Bun, TypeScript, React 19, Hono, React Router, TanStack Query, Tailwind, Vite, Cloudflare tooling, and Vitest are already declared. Repository rules describe a Durable Object-backed data layer, thin routes, feature-owned business rules, and append-only migrations. These are a candidate implementation context, not a decision to add an asset subsystem to the current branch now.

Do not assume existing account, file-storage, billing, QR, XLSX, or PDF features merely from transitive dependencies or directory names. Verify current starter functionality and ownership before reuse. Preserve the starter's `Db` naming/export conventions and backup locking when planning writes. At implementation time run the required `bun run check` and `bun run test` and exercise actual browser surfaces. This documentation-only recording does not require application changes.

## 12. Source register and traceability

All sources below were opened via ego-browser on the research date.

| ID | Source | Main evidence |
|---|---|---|
| S0 | [Guide index](https://www.inventa.id/panduan-manajemen-aset/) | Scope and 12 chapter links |
| S1 | [Asset page](https://www.inventa.id/panduan-manajemen-aset/halaman-aset/) | Active/inactive, discovery, XLSX |
| S2 | [Categories](https://www.inventa.id/panduan-manajemen-aset/kategori-aset/) | Two levels, deletion reassignment |
| S3 | [Create asset](https://www.inventa.id/panduan-manajemen-aset/menyimpan-aset-baru/) | Required fields, uploads, initial history |
| S4 | [Edit and delete](https://www.inventa.id/panduan-manajemen-aset/edit-hapus-aset/) | Permanent deletion versus deactivation |
| S5 | [History](https://www.inventa.id/panduan-manajemen-aset/riwayat-aset/) | Append, correct and delete movement records |
| S6 | [Finance](https://www.inventa.id/panduan-manajemen-aset/keuangan/) | Income/expense entries and totals |
| S7 | [Inactive assets](https://www.inventa.id/panduan-manajemen-aset/aset-non-aktif/) | Lifecycle restrictions and reactivation |
| S8 | [Asset card](https://www.inventa.id/panduan-manajemen-aset/kartu-aset/) | Active asset PDF |
| S9 | [QR codes](https://www.inventa.id/panduan-manajemen-aset/qr-code/) | Download, smartphone view, A4 labels |
| S10 | [Master data](https://www.inventa.id/panduan-manajemen-aset/master-data/) | Five classification types |
| S11 | [Settings](https://www.inventa.id/panduan-manajemen-aset/pengaturan/) | Templates, label text, scan visibility |
| S12 | [Profile](https://www.inventa.id/panduan-manajemen-aset/profil-pengguna/) | Identity, verification, renewal, invoices |

Illustrations inspected visually in the same browser:
- [Asset creation form](https://www.inventa.id/wp-content/uploads/2023/02/aset-baru-1.jpg): detailed fields and required markers.
- [History form](https://www.inventa.id/wp-content/uploads/2023/02/riwayat-aset-1.jpg): condition/completeness and effective date.
- [Deactivation dialog](https://www.inventa.id/wp-content/uploads/2023/02/aset-non-aktif2.jpg): required date/reason and optional notes.
- [Bulk label printing](https://www.inventa.id/wp-content/uploads/2023/02/print-qr-code.jpg): duplicate copies, queue, A4 and illustrated size.
- [Settings form](https://www.inventa.id/wp-content/uploads/2023/02/halaman-pengaturan.jpg): code tokens, new-assets-only behavior, label-text length guidance and individual disclosure controls.

Research completeness: 12 of 12 linked guide chapters covered. Runtime parity, downloadable artifact contents, complete selector options, billing/provider protocols, and depreciation math remain unverified rather than inferred.

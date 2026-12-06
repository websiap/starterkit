# Blog: a simple single-author blog

Status: reviewed with the user (2026-12-06). Domain model: [DOMAIN.md](DOMAIN.md). Plan: [PLAN.md](PLAN.md). Resume
work from [HANDOFF.md](HANDOFF.md).

## Goal

One person writes and publishes a blog, in the admin or through an AI agent (MCP). They choose how it looks from a few
presets in the admin settings, without code or a deploy. The blog serves posts, categories, tags, static pages, an
archive, search, an RSS feed, and a sitemap.

The blog is built for writing, not for modelling content. A site that needs its own content types or templates uses
Ruang CMS (`usecase/cms`) instead.

### Decisions

| Topic | Decision |
|---|---|
| Names | Worker `blog`, Durable Object class `BlogDb`, installer title "Blog". The site's name is `site.title`. |
| Authors | One author. Only admins write; the public site shows the author from settings (§4), not from accounts. Public signup is off and hidden. |
| Appearance | Presets only: a layout, an accent color, a font, and a color scheme, chosen in settings (§4). No custom CSS, templates, or widgets. |
| Content format | Markdown, rendered on the server with markdown-it. Raw HTML is never rendered. |
| Media | Image bytes in R2 (binding `MEDIA`); their metadata in SQLite. |
| Data | Everything else in the starter's SQLite Durable Object, through the `blog` plugin. |
| Time | Instants are stored in UTC. Dates are shown, entered, and grouped in the time zone of `blog.timeZone` (WIB by default). |
| AI agents | The starter's MCP, admins only. An agent writes, publishes, and schedules posts and pages, adds images, and changes the appearance presets; it never deletes (§5). |

### Out of scope (first release)

Comments, multiple authors and roles, custom templates or CSS, newsletters, scheduled publishing with notifications,
old-slug redirects, revisions history, and server-side image resizing. Each can be added later without changing the
data in §1.

## 1. Content

The plugin is `src/features/blog/`. Its `Db` methods start with `blog`, and its migrations with `blog_`.

A post or page is **visible** when its status is `published` and its `published_at` is not in the future. Only visible
content reaches visitors: public pages, the feed, the sitemap, search, and media serving all use this one rule.

### Posts

| Field | Rule |
|---|---|
| `title` | 1 to 200 characters. |
| `slug` | 1 to 160 characters, `[a-z0-9-]`, unique among posts. Filled from the title when empty (slugify, see §7). |
| `excerpt` | Optional, up to 300 characters. Used in lists, the feed, and the meta description. When empty, the first paragraph of the body, as plain text, cut to 160 characters, takes its place. |
| `body` | Markdown, 1 to 100,000 characters. |
| `cover` | Optional media id, with alt text up to 200 characters. |
| `category` | Optional, one category. Deleting the category leaves the post uncategorized. |
| `tags` | Zero to 10 tags. |
| `status` | `draft` or `published`. |
| `published_at` | A UTC instant, set on the first publish; the author may change it (back-date). A future `published_at` keeps the post hidden until then, which gives simple scheduling without a timer. |
| `updated_at` | Set by every write. |

- Unpublishing returns a post to `draft` and keeps `published_at`.
- Every write sends the `updated_at` it read. A stale write is refused with 409 and the current post, so the editor
  keeps the author's input.
- The slug of a published post may change. The editor warns first that links to the old address will answer 404.

### Categories and tags

- A category has a name (1 to 80 characters, unique), a slug, and an optional description (up to 300 characters).
- A tag has a name (1 to 40 characters, unique) and a slug. Typing a new tag in the post editor creates it.
- Deleting a category or a tag removes it from its posts; the posts stay.
- A category or tag with no visible post is left out of the public site: its page answers 404, and the sitemap and the
  sidebar leave it out.

### Pages

A page is a static page such as "Tentang" or "Kontak": `title`, `slug`, Markdown `body`, `status`, `published_at` (set
on the first publish, as for posts), `updated_at`, and a `menu_order` (empty means not in the menu). Pages are flat: no
parent pages.

A page lives at `/<slug>`. Its slug cannot take the first segment of a file route (`p`, `pratinjau`, `kategori`,
`tag`, `arsip`, `cari`, `media`, `feed.xml`, `sitemap.xml`, `robots.txt`, `admin`, `app`, `api`, `mcp`, `oauth`, and the
starter's own paths). The list of reserved segments is computed from the routes, as Ruang CMS does in
`templates/routes.ts`, not typed by hand.

### Media

- Formats: JPEG, PNG, WebP, GIF, or AVIF, recognized by their bytes, at most 5 MB, on every path in (admin, agent upload,
  URL import).
- The admin's browser downsizes an image before upload: longest side at most 1,600 px, saved as WebP (quality about
  0.85, transparency kept). GIF and AVIF are sent as they are. Images from agents are stored as sent.
- Each image has alt text (up to 200 characters) that the editor and agents use when they insert the image.
- An image used by a post or a page (its cover, or a `/media/<id>` link in its body), in any status, cannot be deleted.
  The admin shows where it is used.
- `/media/<id>` serves an image only when visible content uses it, or when an admin asks. Long cache headers, as the
  brand plugin does for its files.

## 2. Public site

The plugin disables `home` and serves `/` itself (AGENTS.md, "Routes, pages, and tests of a plugin").

| Path | Content |
|---|---|
| `/` | Visible posts, newest first, paginated (`?halaman=2`), `blog.postsPerPage` per page. |
| `/p/:slug` | One post: title, date, reading time, category, tags, cover, body, the author box, and previous/next links. |
| `/kategori/:slug`, `/tag/:slug` | Posts of a category or tag, paginated. |
| `/arsip` | Every visible post, grouped by year and month in `blog.timeZone`. |
| `/cari?q=` | Full-text search over the titles, excerpts, and bodies of visible posts (SQLite FTS5). |
| `/<slug>` | A visible page (the plugin's `routes/public/[...path].tsx` fallback). |
| `/feed.xml` | RSS 2.0 with the 20 newest visible posts: title, link, date, category, excerpt, and the full rendered body. |
| `/sitemap.xml`, `/robots.txt` | Visible posts and pages, and the categories and tags that have a visible post; `robots.txt` names the sitemap. |
| `/pratinjau/:id` | Admins only: a post or page in any status, with the public layout and presets. `Cache-Control: private, no-store` and `noindex`. Anyone else gets the 404 page. |

- Every public page sets a title, a meta description, a canonical URL, and Open Graph and Twitter tags. A post adds its
  cover as `og:image` and a `BlogPosting` JSON-LD block. The feed is linked from the head.
- Every public page except `/pratinjau` reads only visible data. A missing or hidden post, page, category, or tag
  answers the 404 page.
- Addresses in the feed, sitemap, and meta tags use the request's origin, as `usecase/donations` does. In the feed,
  relative links and `/media/<id>` images in the body become absolute.
- Search indexes every post and filters by visibility when it queries, so a scheduled post becomes searchable when its
  time comes, without a write.
- Public pages send short cache headers (`max-age=60`); the feed and sitemap `max-age=300`.
- The header shows the logo or site name (brand plugin, `site.title`), the tagline, and a menu with the visible pages
  that have a `menu_order`. The footer shows the social links and a feed link.

### Markdown

- markdown-it with HTML off, so raw HTML is escaped. Links must be `http`, `https`, or `mailto`, or relative.
- Images are allowed only from the blog's own `/media/<id>`; any other image becomes a link.
- Headings get ids so that a reader can link to a section. Code blocks keep their language class; no highlighter in the
  first release.
- One module renders Markdown for the public site, the feed, the preview, and the editor preview.

## 3. Admin

All under `/admin`, behind the starter's admin authorization. `src/project/config.ts` sets `areas: 'combined'` (the blog
has no member app) and disables `notes` and `home`.

| Page | Content |
|---|---|
| Dashboard | Counts of published, scheduled, and draft posts, the latest drafts, and links to write a post and to view the site. |
| Posts | List with status (draft, scheduled, published), category, and date; filter by status and category; search by title. |
| Post editor | Title, slug, Markdown body with a preview toggle, an image button that opens the media library, excerpt, cover, category, tags, `published_at` (in `blog.timeZone`). Buttons: save draft, publish, unpublish, preview (`/pratinjau/:id`), view on site. Warns before leaving with unsaved changes, and before changing the slug of a published post. |
| Pages | List and editor (the same editor without category, tags, and cover). |
| Categories, Tags | List, create, rename, delete. |
| Media | Upload (downsized in the browser), alt text, where each image is used, delete. |
| Settings | The starter's settings page, with the blog's section (§4) and the starter's MCP section. |

Field errors come back as `{ error, fields }` with status 400, as in Ruang CMS. UI text is Indonesian.

## 4. Settings and presets

Declared in `src/features/blog/settings.ts`; every value is `public` because the public pages read it. The site name and
the logo stay with the starter (`site.title`, the brand plugin).

| Key | Type | Values (default first) |
|---|---|---|
| `blog.tagline` | text, up to 160 | empty |
| `blog.layout` | select | `minimal` (one column, text list), `majalah` (grid of cards with covers), `sidebar` (list with a sidebar: about, categories, tags) |
| `blog.accent` | select | `biru`, `hijau`, `ungu`, `merah`, `oranye`, `abu` |
| `blog.font` | select | `sans`, `serif`, `mono` (system font stacks, no web font downloads) |
| `blog.colorScheme` | select | `auto` (follows the device), `terang`, `gelap` |
| `blog.timeZone` | select | `Asia/Jakarta` (WIB), `Asia/Makassar` (WITA), `Asia/Jayapura` (WIT) |
| `blog.postsPerPage` | number, 5 to 30 | 10 |
| `blog.showReadingTime` | boolean | true |
| `blog.authorName` | text, up to 80 | empty: the author box is hidden |
| `blog.authorBio` | textarea, up to 300 | empty |
| `blog.social<Name>` | text (URL) | empty: `socialEmail`, `socialInstagram`, `socialX`, `socialFacebook`, `socialYoutube`, `socialGithub`, `socialLinkedin` (setting keys are `<feature>.<camelCase>`) |

- Presets are CSS: the public layout sets classes and CSS variables from the settings; the styles live in
  `src/project/` and are linked from `src/project/head.tsx`. Each preset and each accent meets WCAG AA contrast in both
  color schemes.
- `src/project/public.tsx` provides the public `Layout` and `NotFound`, so the 404 page follows the presets too.

## 5. AI agents (MCP)

The starter's MCP (README, "MCP (AI apps)") with tools in `src/features/blog/tools.ts`. Every tool is for admins only,
and calls the same RPC methods and parsers as the admin routes, so validation, slug rules, and the stale-write 409 are
the same. The starter's limits apply (a request body up to 128 KiB; a longer post body is refused with a tool error).
The consent page says the connection may read, write, and publish posts.

| Kind | Tools |
|---|---|
| Read | `blog.postsList` (filter by status, category, tag; search by text), `blog.postGet` (with Markdown body and `updated_at`), `blog.pagesList`, `blog.pageGet`, `blog.categoriesList`, `blog.tagsList`, `blog.mediaList` (id, alt, size, type, URL), `blog.settingsGet` (the blog's settings, `site.title`, and the public origin, so the agent can give the link of a post) |
| Write | `blog.postSave` (create or update; tags by name, created when new), `blog.postPublish` (with an optional `published_at` to schedule or back-date), `blog.postUnpublish`, `blog.pageSave`, `blog.pagePublish`, `blog.pageUnpublish`, `blog.categoryCreate`, `blog.mediaUploadTicket`, `blog.mediaImport`, `blog.appearanceSet` |

- No tool deletes anything, renames or deletes categories and tags, changes the page menu order, or changes settings
  other than the appearance presets.
- `blog.appearanceSet` changes only `blog.layout`, `blog.accent`, `blog.font`, `blog.colorScheme`, and `blog.tagline`.
  The starter's `saveSettings` needs a browser session, so the blog's own write method checks the account is an
  active admin, validates each value with the settings registry (`validateSetting`), and stores it with `putSetting`.

### Agent image upload

1. `blog.mediaUploadTicket` (write), with the image's alt text, returns an upload URL, a ticket, its expiry, and an
   example `curl` command.
2. The agent sends the bytes: `curl -X POST -H "Authorization: Bearer <ticket>" --data-binary @foto.jpg <url>`. The
   route sits under the plugin's `serverApi` prefix, so the browser checks (same Origin, session) do not apply; it
   checks the ticket itself.
3. The answer is `{ id, url }`; the agent inserts `![alt](/media/<id>)` or sets the post's cover.

- A ticket is single use, valid for 10 minutes, and bound to the account. Only its SHA-256 is kept, in the Durable
  Object's memory (as `src/features/backup/tickets.ts` does), so a restart drops open tickets. At most 10 open tickets
  per account.
- The upload redeems the ticket before it stores anything, then checks again that the account is an active admin. The
  bytes follow §1 Media (formats by bytes, 5 MB); a body over 5 MB is refused before it is read in full.

### URL import

`blog.mediaImport` (write) takes an `https` URL and alt text. The server fetches it: `https` only at every step, at
most 3 redirects, a 10-second timeout, at most 5 MB (the download stops past it), and the bytes follow §1 Media. Errors
come back as tool errors in Indonesian.

## 6. Storage, backup, recovery

- The starter's backup holds the SQLite data (posts, pages, categories, tags, media metadata, settings). It does not
  hold R2 bytes. A recovery note (`docs/blog/RECOVERY.md`) copies Ruang CMS's procedure: back up the bucket, restore
  both, and run a check that every media row has its object.
- Every write that touches several rows (a post with its tags, its search entry, and its media uses) runs in one
  `storage.transactionSync`, inside `write(...)`.
- An upload stores the R2 object first and the media row second; when the row cannot be written, the object is
  deleted.

## 7. Reuse

Copied (never imported across branches), with their tests:

| Piece | From |
|---|---|
| Markdown renderer without raw HTML, safe URLs | `usecase/lms` `src/features/lms/markdown.ts`, `usecase/cms` `templates/render.tsx` |
| Editor preview loaded on demand | `usecase/feedback` `app/MarkdownPreview.tsx` |
| Image sniffing, limits, upload helpers, referenced-media rule, R2 recovery check | `usecase/cms` `media/` and `RECOVERY.md` |
| Slugify, reserved segments from file routes, stale-write 409 | `usecase/cms` `entries/contract.ts`, `templates/routes.ts` |
| Posts, categories, and pages admin and public pages | `cms/v0.1.0` `src/features/cms/{posts,categories,pages}` |
| FTS5 search | `usecase/feedback` `schema.ts`, `usecase/ruangtim` `search-schema.ts` |
| Sitemap, robots, page head with OG tags | `usecase/donations` `routes/public/sitemap.xml.tsx`, `src/project/page-head` |
| MCP tools for admins, schemas, consent text | `usecase/cms` `src/features/cms/tools.ts` |

From `main`: settings (`validateSetting`, `putSetting`), brand, backup, auth, MCP, uploads (`upload = { maxSize }`),
`serverApi`, single-use tickets (`src/features/backup/tickets.ts`), dates in a time zone (`src/ui/period.ts`), and the
public layout slot. New: the RSS feed, the browser downsizing, the upload ticket route, and the URL import.

## 8. Acceptance

| ID | Observable result |
|---|---|
| BLOG-01 | The admin writes a post with a cover, a category, and tags, saves a draft, and publishes it. The draft is not public; the published post is at `/p/:slug`. |
| BLOG-02 | A stale save returns 409 and the editor keeps the input. Invalid fields and a taken slug return 400 with field errors. |
| BLOG-03 | A post with a future `published_at` stays off every public page, the feed, the sitemap, search, and media serving until that time, then appears without a write. |
| BLOG-04 | Changing the layout, accent, font, or color scheme in settings changes every public page, the 404 page included, without a deploy. |
| BLOG-05 | Raw HTML in Markdown is escaped; a `javascript:` link and an outside image are not rendered as such. |
| BLOG-06 | `/feed.xml` validates as RSS 2.0 with absolute links and images; `/sitemap.xml` lists exactly the visible posts and pages and the categories and tags that have a visible post. |
| BLOG-07 | An image used by a post cannot be deleted; an image used only by a draft is not served to visitors. |
| BLOG-08 | A page slug that a file route already serves is refused. A visible page answers at `/<slug>`. |
| BLOG-09 | Search finds a visible post by a word of its body and never returns a draft or a scheduled post. |
| BLOG-10 | Anonymous users cannot open the admin, its API, `/pratinjau`, or a draft. Public signup is not offered. |
| BLOG-11 | An admin sees a draft at `/pratinjau/:id` with the public layout; the answer is `private, no-store` and `noindex`. |
| BLOG-12 | With `blog.timeZone` set to WIT, a post published at 23:30 WIB on the last day of a month is shown and archived in the next month. |
| BLOG-13 | Through MCP, an admin's agent creates a draft, publishes it, schedules another, and unpublishes one; no tool deletes. A member's or a read-only grant's call to a write tool answers like an unknown tool. |
| BLOG-14 | An upload ticket stores one image once; a second use, an expired ticket, or a ticket of an account that is no longer an admin is refused, and nothing is stored. |
| BLOG-15 | URL import refuses `http`, a redirect to `http`, a file over 5 MB, and bytes that are not an allowed image. |
| BLOG-16 | `blog.appearanceSet` changes the layout preset and refuses any other setting key. |

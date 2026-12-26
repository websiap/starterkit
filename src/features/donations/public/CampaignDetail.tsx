import { Script } from 'vite-ssr-components/hono'
import { PublicLayout } from '@/public/layout'
import { readmoreCut, showDeadline, type PublicCampaign, type PublicDonation } from '@/features/donations/contract'
import { displayAmount, displayDecimal, parseAmount } from '@/features/donations/money'
import { boxConfig, closedNote, DonorFragment } from './fragments'

/**
 * The public campaign page at its short link, laid out like the prototype: the banner, the category eyebrow and
 * title over a stats card, then the story and the updates, with the donation box aside on wide screens (the box
 * itself is the client entry public/donate.ts, driven by the campaign's current form). The story and update bodies
 * are sanitized on save (content.ts), so they render as HTML; Hono JSX escapes everything else.
 *
 * The page's sections follow the campaign's menu option (INVENTORY 2.25): "tab" shows them as tabs like the
 * prototype, "list" stacks them. The donor and prayer tabs arrive with the donation phase. A long story is cut with
 * a native "Baca selengkapnya" expander when the page's readmore option says so. The layout and classes come from
 * src/project/public.css.
 */

/**
 * The share button (INVENTORY 2.23), in the banner's corner: one "Bagikan" that opens the phone's own share sheet where
 * there is one (public/share.ts), and otherwise a small menu of the campaign's short link into WhatsApp, Facebook,
 * Telegram and email, plus a copy button. `url` is the campaign's absolute address on the site this request came to (the
 * canonical link's), so it opens from another app; caches keep the page per full address, so each address of the app
 * shares itself. No donor name, no invoice number, no private key. The menu is a native <details>, so it works without
 * JavaScript.
 */
const SHARE_ICON = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>

function Share({ campaign, url }: { campaign: PublicCampaign; url: string }) {
  const text = `${campaign.title} — ${url}`
  const links = [
    { label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(text)}` },
    { label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}` },
    { label: 'Telegram', href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(campaign.title)}` },
    { label: 'Email', href: `mailto:?subject=${encodeURIComponent(campaign.title)}&body=${encodeURIComponent(text)}` },
  ]
  return <details class="campaign-share" id="campaign-share" data-share-path={`/k/${campaign.slug}`} data-share-title={campaign.title}>
    <summary class="campaign-share-toggle">{SHARE_ICON}<span>Bagikan</span></summary>
    <div class="campaign-share-menu">
      {links.map(link => <a class="campaign-share-btn" href={link.href} key={link.label} target="_blank" rel="noopener noreferrer nofollow">{link.label}</a>)}
      <button type="button" class="campaign-share-btn campaign-share-copy" data-share-copy>Salin tautan</button>
      <span class="campaign-share-note" data-share-note role="status" aria-live="polite"></span>
    </div>
    <Script src="/src/features/donations/public/share.ts" />
  </details>
}

/** The story, cut with a native expander when the page's readmore option says so and the story is long enough. */
function Story({ html, readmore }: { html: string; readmore: boolean }) {
  const cut = readmore ? readmoreCut(html) : null
  if (cut === null) return <div class="campaign-story" dangerouslySetInnerHTML={{ __html: html }} />
  return <>
    <div class="campaign-story" dangerouslySetInnerHTML={{ __html: cut }} />
    <details class="campaign-readmore">
      <summary>Baca selengkapnya</summary>
      <div class="campaign-story" dangerouslySetInnerHTML={{ __html: html.slice(cut.length) }} />
    </details>
  </>
}

/** One section of the page: the story, the updates, the donors or the prayers. */
function Section({ campaign, which, donors }: { campaign: PublicCampaign; which: 'cerita' | 'kabar' | 'donatur' | 'doa'; donors: PublicDonation[] }) {
  if (which === 'cerita') return <Story html={campaign.story} readmore={campaign.readmore} />
  if (which === 'kabar') return <div class="campaign-updates-list">
    {campaign.updates.map(update => <article class="campaign-update" key={update.id}>
      <p class="update-date">{showDeadline(update.shownAt)}</p>
      <h3>{update.title}</h3>
      <div class="campaign-story" dangerouslySetInnerHTML={{ __html: update.body }} />
    </article>)}
  </div>
  if (which === 'donatur') return <DonorFragment donations={donors} />
  // The prayers are the confirmed gifts that left one, still anonymous when the gift was.
  return <DonorFragment donations={donors.filter(donation => donation.prayer)} empty="Belum ada doa yang masuk." />
}

/** Tabs for the page's sections, as the prototype's tab list; a small script switches the panels. */
function TabsScript() {
  return <script dangerouslySetInnerHTML={{ __html:
    `document.querySelectorAll('.campaign-tabs').forEach(function(list){` +
    `list.addEventListener('click',function(event){` +
    `var button=event.target.closest('[data-tab]');if(!button)return;` +
    `list.querySelectorAll('[data-tab]').forEach(function(b){b.setAttribute('aria-selected',String(b===button))});` +
    `list.closest('.campaign-tabs-root').querySelectorAll('[data-panel]').forEach(function(p){p.hidden=p.dataset.panel!==button.dataset.tab});` +
    `})})` }} />
}

/** The deadline note next to the progress: the days left, or the date itself once the deadline has passed. */
function deadlineNote(deadline: string | null, archived: boolean) {
  if (!deadline) return null
  const left = Math.ceil((Date.parse(`${deadline}T00:00:00Z`) - Date.now()) / 86_400_000)
  if (archived || left < 0) return `Berakhir ${showDeadline(deadline)}`
  if (left === 0) return 'Berakhir hari ini'
  return `${left} hari lagi`
}

/** The donation box's data, for the client entry. `<` is escaped so a value can never close the tag. */
// boxConfig lives in public/fragments.tsx, which the short-form embed shares.

export function CampaignDetail({ campaign, url, donors, turnstileSiteKey = '' }: { campaign: PublicCampaign; url: string; donors: PublicDonation[]; turnstileSiteKey?: string }) {
  const sections = [
    campaign.story && { name: 'cerita', label: 'Cerita' },
    campaign.updates.length > 0 && { name: 'kabar', label: 'Kabar', count: campaign.updates.length },
    { name: 'donatur', label: 'Donatur' },
    { name: 'doa', label: 'Doa' },
  ].filter(Boolean) as { name: 'cerita' | 'kabar' | 'donatur' | 'doa'; label: string; count?: number }[]
  const tabbed = campaign.menuType === 'tab' && sections.length > 1
  const deadline = deadlineNote(campaign.deadline, campaign.status === 'archived')
  // The confirmed total and the donor count come from the paid donations (slice 3's checkout).
  const collected = displayDecimal(campaign.collected, campaign.currency)
  const progress = campaign.progress ?? 0

  const open = !!campaign.form?.type && !closedNote(campaign)

  return <PublicLayout><main class="campaign-page">
    <div class="campaign-hero">
      {campaign.cover
        ? <img class="campaign-banner-img" src={campaign.cover} alt={`Sampul ${campaign.title}`} />
        : <div class="campaign-banner" aria-hidden="true"></div>}
      <Share campaign={campaign} url={url} />
    </div>
    <div class="campaign-layout">
      <article class="campaign-article">
        <header class="campaign-header">
          <p class="eyebrow">{campaign.category}</p>
          <h1>{campaign.title}</h1>
          <div class="campaign-stats">
            <p class="campaign-stats-label">Dana terkumpul</p>
            <p class="campaign-target">{collected}</p>
            {campaign.target && <p class="campaign-stats-note">dari target {displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)}</p>}
            <div class="progress-bar" role="img" aria-label={`Terkumpul ${collected}`}>
              <div class="progress-fill" style={`width:${progress}%${campaign.target ? '' : ';opacity:.35'}`}></div>
            </div>
            <div class="campaign-stats-meta">
              <p class="campaign-stats-note"><b>{campaign.donors}</b> donatur</p>
              <p class="campaign-stats-note">{deadline ? <b>{deadline}</b> : 'Tanpa batas waktu'}</p>
            </div>
            {closedNote(campaign) && <p class="campaign-closed">{closedNote(campaign)}</p>}
            {/* On phones the box is a sheet: this opens it, like the bar at the bottom of the screen. */}
            {open && <a class="campaign-donate-btn" href="#donate">Donasi sekarang</a>}
          </div>
          {campaign.location && <p class="campaign-location">{campaign.location}
            {campaign.locationUrl && <> · <a href={campaign.locationUrl} rel="noopener noreferrer nofollow" target="_blank">Lihat di peta</a></>}
          </p>}
        </header>
        {tabbed
          ? <div class="campaign-tabs-root">
            <div class="campaign-tabs" role="tablist" aria-label="Bagian kampanye">
              {sections.map((section, index) => <button type="button" class="campaign-tab" data-tab={section.name}
                aria-selected={index === 0 ? 'true' : 'false'} key={section.name}>{section.label}
                {section.count && <span class="campaign-tab-count">{section.count}</span>}
              </button>)}
            </div>
            {sections.map((section, index) => <section class="campaign-panel" data-panel={section.name}
              hidden={index !== 0 ? true : undefined} key={section.name}><Section campaign={campaign} which={section.name} donors={donors} /></section>)}
            <TabsScript />
          </div>
          : sections.map(section => <section class="campaign-story-section" key={section.name}>
            <h2>{section.label}</h2>
            <Section campaign={campaign} which={section.name} donors={donors} />
          </section>)}
      </article>
      {/* The box only exists once the campaign's form has a variant; a placeholder form (type null) shows no box. */}
      {campaign.form?.type && <aside class="donate-aside" id="donate">
        <div class="donate-box" id="donate-box">
          <noscript>Aktifkan JavaScript untuk berdonasi.</noscript>
        </div>
        <script id="donate-config" type="application/json" dangerouslySetInnerHTML={{ __html: boxConfig(campaign, turnstileSiteKey) }} />
      </aside>}
    </div>
    {/* The call to action on phones: a bar fixed to the bottom of the screen that opens the donation sheet. */}
    {open && <div class="donate-cta" id="donate-cta">
      <a class="donate-cta-btn" href="#donate">Donasi sekarang</a>
    </div>}
    <Script src="/src/features/donations/public/donate.ts" />
  </main></PublicLayout>
}

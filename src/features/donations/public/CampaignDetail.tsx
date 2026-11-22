import { PublicLayout } from '@/public/layout'
import { readmoreCut, showDeadline, type PublicCampaign } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'

/**
 * The public campaign page at its short link, laid out like the prototype: the banner, the category eyebrow and
 * title over a stats card (target and deadline; the collected total, its progress and the donor count arrive with
 * the donation phase), then the story and the updates. The story and update bodies are sanitized on save
 * (content.ts), so they render as HTML; Hono JSX escapes everything else.
 *
 * The page's sections follow the campaign's menu option (INVENTORY 2.25): "tab" shows them as tabs like the
 * prototype, "list" stacks them. The donor and prayer tabs arrive with the donation phase. A long story is cut with
 * a native "Baca selengkapnya" expander when the page's readmore option says so. The layout and classes come from
 * src/project/public.css.
 */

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

/** One section of the page: the story, or the updates. */
function Section({ campaign, which }: { campaign: PublicCampaign; which: 'cerita' | 'kabar' }) {
  if (which === 'cerita') return <Story html={campaign.story} readmore={campaign.readmore} />
  return <div class="campaign-updates-list">
    {campaign.updates.map(update => <article class="campaign-update" key={update.id}>
      <p class="update-date">{showDeadline(update.shownAt)}</p>
      <h3>{update.title}</h3>
      <div class="campaign-story" dangerouslySetInnerHTML={{ __html: update.body }} />
    </article>)}
  </div>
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

export function CampaignDetail({ campaign }: { campaign: PublicCampaign }) {
  const sections = [
    campaign.story && { name: 'cerita', label: 'Cerita' },
    campaign.updates.length > 0 && { name: 'kabar', label: 'Kabar', count: campaign.updates.length },
  ].filter(Boolean) as { name: 'cerita' | 'kabar'; label: string; count?: number }[]
  const tabbed = campaign.menuType === 'tab' && sections.length > 1

  return <PublicLayout><main class="campaign-page">
    {campaign.cover
      ? <img class="campaign-banner-img" src={campaign.cover} alt={`Sampul ${campaign.title}`} />
      : <div class="campaign-banner" aria-hidden="true"></div>}
    <header class="campaign-header">
      <p class="eyebrow">{campaign.category}</p>
      <h1>{campaign.title}</h1>
      <div class="campaign-stats">
        <div class="campaign-stats-main">
          <p class="campaign-target">{campaign.target ? displayAmount(BigInt(campaign.target), campaign.currency) : 'Tanpa target'}</p>
          <p class="campaign-stats-note">
            {campaign.target ? 'target donasi' : 'kampanye ini meminta seikhlasnya'}
            {campaign.deadline && <> · Berakhir {showDeadline(campaign.deadline)}</>}
          </p>
        </div>
        {campaign.status === 'archived' && <p class="campaign-closed">Kampanye ini sudah diarsipkan.</p>}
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
          hidden={index !== 0 ? true : undefined} key={section.name}><Section campaign={campaign} which={section.name} /></section>)}
        <TabsScript />
      </div>
      : sections.map(section => <section class="campaign-story-section" key={section.name}>
        <h2>{section.name === 'cerita' ? 'Cerita' : 'Kabar terbaru'}</h2>
        <Section campaign={campaign} which={section.name} />
      </section>)}
    <p class="campaign-note">Penggalangan dana belum dibuka.</p>
  </main></PublicLayout>
}

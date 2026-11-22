import { PublicLayout } from '@/public/layout'
import { showDeadline, type PublicCampaign } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'

/**
 * The public campaign page at its short link, laid out like the prototype: the banner, the category eyebrow and
 * title over a stats card (target and deadline; the collected total, its progress and the donor count arrive with
 * the donation phase), the story and the updates. The story and update bodies are sanitized on save (content.ts),
 * so they render as HTML; Hono JSX escapes everything else. The donation box and the donor list arrive with phases
 * 3 and 4, as do the page's tab/stacked display options (INVENTORY 2.25) — the sections stack until then.
 * The layout and classes come from src/project/public.css.
 */
export function CampaignDetail({ campaign }: { campaign: PublicCampaign }) {
  return <PublicLayout><main class="campaign-page">
    <div class="campaign-banner" aria-hidden="true"></div>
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
    {campaign.story && <section class="campaign-story-section">
      <h2>Cerita</h2>
      <div class="campaign-story" dangerouslySetInnerHTML={{ __html: campaign.story }} />
    </section>}
    {campaign.updates.length > 0 && <section class="campaign-updates">
      <h2>Kabar terbaru</h2>
      {campaign.updates.map(update => <article class="campaign-update" key={update.id}>
        <p class="update-date">{showDeadline(update.shownAt)}</p>
        <h3>{update.title}</h3>
        <div class="campaign-story" dangerouslySetInnerHTML={{ __html: update.body }} />
      </article>)}
    </section>}
    <p class="campaign-note">Penggalangan dana belum dibuka.</p>
  </main></PublicLayout>
}

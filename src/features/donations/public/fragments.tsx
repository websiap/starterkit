/** @jsxImportSource hono/jsx */
// The embed fragments (DESIGN §6, INVENTORY 13.3–13.4, 13.6): the campaign card, its form, the progress, the totals
// (optionally for one year), the donor list and the update list. Each is a server-rendered fragment of real public
// data — the same reads the campaign page and the listing use, so a fragment can never show more than they do. The
// external CTA sits here too (INVENTORY 2.24, 2.26): the legacy hard-coded zakat referral link became a per-campaign
// external link button instead of site-specific code.
import { Script } from 'vite-ssr-components/hono'
import type { PublicCampaign, PublicDonation, PublicTotals } from '@/features/donations/contract'
import { campaignPath, showDeadline, timeAgo } from '@/features/donations/contract'
import { displayAmount, displayDecimal, parseAmount } from '@/features/donations/money'
import { deadlineNote } from './Listing'

/** Why a campaign takes no donation, or null while it does: archived, or past its deadline. */
export const closedNote = (campaign: PublicCampaign) => campaign.status === 'archived'
  ? 'Kampanye ini sudah diarsipkan dan tidak menerima donasi baru.'
  : campaign.ended ? 'Kampanye ini sudah berakhir dan tidak menerima donasi baru.' : null

/** The donation box's data, for the client entry. `<` is escaped so a value can never close the tag. */
export const boxConfig = (campaign: PublicCampaign, loggedIn: boolean, turnstileSiteKey = '') => JSON.stringify({
  id: campaign.id, slug: campaign.slug, currency: campaign.currency, form: campaign.form, closed: campaign.status === 'archived' || campaign.ended, loggedIn,
  banks: campaign.banks, turnstileSiteKey,
}).replace(/</g, '\\u003c')

const collectedOf = (campaign: PublicCampaign) => displayDecimal(campaign.collected, campaign.currency)

const daysLeftNote = (campaign: PublicCampaign) => campaign.deadline ? deadlineNote(campaign.deadline) : null

/** The progress fragment (INVENTORY 13.3: progress, total collected, donor count, donation count). */
export function ProgressFragment({ campaign }: { campaign: PublicCampaign }) {
  const progress = campaign.progress ?? 0
  return <div class="fragment-progress">
    <div class="campaign-stats-main">
      <div>
        <p class="campaign-target">{collectedOf(campaign)}</p>
        <p class="campaign-stats-note">terkumpul{campaign.target ? <> dari {displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)}</> : ''}</p>
      </div>
      {daysLeftNote(campaign) && <p class="campaign-stats-note">{daysLeftNote(campaign)}</p>}
    </div>
    <div class="progress-bar" role="img" aria-label={`Terkumpul ${collectedOf(campaign)}`}>
      <div class="progress-fill" style={`width:${progress}%${campaign.target ? '' : ';opacity:.35'}`}></div>
    </div>
    <p class="campaign-stats-note">{campaign.donors > 0 ? `${campaign.donors} donatur` : 'Belum ada donatur'}</p>
    {closedNote(campaign) && <p class="campaign-closed">{closedNote(campaign)}</p>}
  </div>
}

/** The totals fragment: confirmed money and counts per currency, never summed across currencies. */
export function TotalsFragment({ totals }: { totals: PublicTotals }) {
  if (totals.sections.length === 0) {
    return <p class="campaign-empty">Belum ada donasi yang tercatat{totals.year ? ` pada ${totals.year}` : ''}.</p>
  }
  return <div class="fragment-totals">
    {totals.sections.map(section => <div class="fragment-total" key={section.currency}>
      <p class="campaign-target">{section.collected}</p>
      <p class="campaign-stats-note">{section.donations} donasi lunas · {section.campaigns} kampanye</p>
    </div>)}
  </div>
}

/** The donor list (INVENTORY 13.3), honouring anonymity: an anonymous gift is named "Hamba Allah" and its prayer
 *  carries no name either. Nothing here identifies a contact. */
export function DonorFragment({ donations, empty = 'Belum ada donasi yang masuk.' }: { donations: PublicDonation[]; empty?: string }) {
  if (donations.length === 0) return <p class="campaign-empty">{empty}</p>
  return <div class="fragment-donors">
    {donations.map((donation, index) => <div class="fragment-donor" key={`${donation.paidAt}-${index}`}>
      <div class="fragment-donor-body">
        <p class="fragment-donor-name">{donation.name}</p>
        <p class="fragment-donor-note">{donation.campaignTitle} · {timeAgo(donation.paidAt)}</p>
        {donation.prayer && <p class="fragment-donor-prayer">“{donation.prayer}”</p>}
      </div>
      <p class="fragment-donor-amount">{displayAmount((parseAmount(donation.amount, donation.currency) ?? 0n), donation.currency)}</p>
    </div>)}
  </div>
}

/** The update list (INVENTORY 13.3 "info/update list"), bodies already sanitized on save. */
export function UpdatesFragment({ campaign, limit = 5 }: { campaign: PublicCampaign; limit?: number }) {
  const updates = campaign.updates.slice(0, limit)
  if (updates.length === 0) return <p class="campaign-empty">Belum ada kabar terbaru.</p>
  return <div class="campaign-updates-list">
    {updates.map(update => <article class="campaign-update" key={update.id}>
      <p class="update-date">{showDeadline(update.shownAt)}</p>
      <h3>{update.title}</h3>
      <div class="campaign-story" dangerouslySetInnerHTML={{ __html: update.body }} />
    </article>)}
  </div>
}

/** The campaign card fragment (INVENTORY 13.4): the cover, the category, the title, the progress and a way in. */
export function CampaignFragment({ campaign }: { campaign: PublicCampaign }) {
  const href = campaignPath(campaign.slug)
  return <a class="fragment-card" href={href} target="_top" rel="noopener">
    {campaign.cover
      ? <img class="campaign-card-cover" src={campaign.cover} alt={`Sampul ${campaign.title}`} loading="lazy" />
      : <div class="campaign-card-cover" aria-hidden="true"></div>}
    <div class="campaign-card-body">
      <p class="eyebrow">{campaign.category}</p>
      <h3>{campaign.title}</h3>
      <div class="campaign-card-progress">
        <div class="progress-bar" role="img" aria-label={`Terkumpul ${collectedOf(campaign)}`}>
          <div class="progress-fill" style={`width:${campaign.progress ?? 0}%${campaign.target ? '' : ';opacity:.35'}`}></div>
        </div>
        <div class="campaign-card-amounts">
          <div>
            <p class="campaign-card-got">{collectedOf(campaign)}</p>
            <p class="campaign-card-note">{campaign.target ? `dari ${displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)}` : 'terkumpul'}</p>
          </div>
          <p class="campaign-card-note">{deadlineNote(campaign.deadline)}</p>
        </div>
      </div>
    </div>
  </a>
}

/** The short form fragment (INVENTORY 13.3 "short form"): the campaign's own donation box, rendered by the same
 *  client entry the campaign page uses, so the arithmetic and the checkout are never a second implementation. */
export function FormFragment({ campaign, loggedIn }: { campaign: PublicCampaign; loggedIn: boolean }) {
  if (!campaign.form?.type) return <p class="campaign-empty">Kampanye ini belum membuka formulir donasi.</p>
  if (closedNote(campaign)) return <p class="campaign-empty">{closedNote(campaign)}</p>
  return <>
    <div class="donate-box" id="donate-box"><noscript>Aktifkan JavaScript untuk berdonasi.</noscript></div>
    <script id="donate-config" type="application/json" dangerouslySetInnerHTML={{ __html: boxConfig(campaign, loggedIn) }} />
    <Script src="/src/features/donations/public/donate.ts" />
  </>
}

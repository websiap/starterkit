/**
 * The campaign listing's four layouts (the prototype's `pub-beranda.html`, INVENTORY 13.1): grid cards, list rows, a
 * horizontally snapping slider, and an expandable list. The same markup serves the public listing at `/` and every
 * stored listing definition's embed, so a style never has two implementations. Server-rendered and link-driven: the
 * load-more step is a URL parameter, which keeps the fragments working without JavaScript inside an iframe.
 */
import type { PublicCampaignCard } from '@/features/donations/contract'
import { campaignPath, showDeadline } from '@/features/donations/contract'
import { displayAmount, displayDecimal, parseAmount } from '@/features/donations/money'

/** The days still left before the deadline, for "N hari lagi"; null once it has passed. */
export const daysLeft = (deadline: string) => {
  const left = Math.ceil((Date.parse(`${deadline}T00:00:00Z`) - Date.now()) / 86_400_000)
  return left >= 0 ? left : null
}

/** The deadline note on a card: the days left, or the date itself once the deadline has passed. */
export const deadlineNote = (deadline: string | null) => {
  if (!deadline) return 'Tanpa batas waktu'
  const left = daysLeft(deadline)
  if (left === null) return `Berakhir ${showDeadline(deadline)}`
  return left === 0 ? 'Berakhir hari ini' : `${left} hari lagi`
}

const collectedOf = (campaign: PublicCampaignCard) => displayDecimal(campaign.collected, campaign.currency)

/** The collected share of the target, 0–100 with one decimal; null without a target (the bar then reads as full,
 *  dimmed, like the prototype's untargeted campaigns). */
const progressOf = (campaign: PublicCampaignCard) => {
  if (!campaign.target) return null
  const target = (parseAmount(campaign.target, campaign.currency) ?? 0n)
  if (target <= 0n) return null
  const collected = campaign.collected === null ? 0n : (parseAmount(campaign.collected, campaign.currency) ?? 0n)
  return Math.min(100, Math.round(Number((collected * 1000n) / target) / 10))
}

const Cover = ({ campaign, className }: { campaign: PublicCampaignCard; className: string }) => campaign.cover
  ? <img class={className} src={campaign.cover} alt={`Sampul ${campaign.title}`} loading="lazy" />
  : <div class={className} aria-hidden="true"></div>

/** The progress bar plus the two amount lines every layout shares. */
function Amounts({ campaign }: { campaign: PublicCampaignCard }) {
  const progress = progressOf(campaign)
  return <>
    <div class="progress-bar" role="img" aria-label={`Terkumpul ${collectedOf(campaign)}`}>
      <div class="progress-fill" style={`width:${progress ?? 100}%${campaign.target ? '' : ';opacity:.35'}`}></div>
    </div>
    <div class="campaign-card-amounts">
      <div>
        <p class="campaign-card-got">{collectedOf(campaign)}</p>
        <p class="campaign-card-note">{campaign.target ? `dari ${displayAmount((parseAmount(campaign.target, campaign.currency) ?? 0n), campaign.currency)}` : 'terkumpul'}</p>
      </div>
      <p class="campaign-card-note">{deadlineNote(campaign.deadline)}</p>
    </div>
  </>
}

/** A grid card: cover, category, title, progress. */
function Card({ campaign }: { campaign: PublicCampaignCard }) {
  return <a class="campaign-card" href={campaignPath(campaign.slug)}>
    <Cover campaign={campaign} className="campaign-card-cover" />
    <div class="campaign-card-body">
      <p class="eyebrow">{campaign.category}</p>
      <h3>{campaign.title}</h3>
      <div class="campaign-card-progress"><Amounts campaign={campaign} /></div>
    </div>
  </a>
}

/** A list row: the cover beside the title and its progress. */
function Row({ campaign }: { campaign: PublicCampaignCard }) {
  return <a class="campaign-row" href={campaignPath(campaign.slug)}>
    <Cover campaign={campaign} className="campaign-row-cover" />
    <div class="campaign-row-body">
      <p class="eyebrow">{campaign.category}</p>
      <h3>{campaign.title}</h3>
      <div class="campaign-card-progress"><Amounts campaign={campaign} /></div>
    </div>
  </a>
}

/** An expandable row: the title first, then the progress, the donor count and its actions behind the summary. */
function Expandable({ campaign, cta }: { campaign: PublicCampaignCard; cta: boolean }) {
  const progress = progressOf(campaign)
  return <details class="campaign-expand">
    <summary>
      <div class="campaign-expand-title">
        <p class="eyebrow">{campaign.category}</p>
        <p class="campaign-expand-name">{campaign.title}</p>
      </div>
      <span class="campaign-expand-share">{progress === null ? collectedOf(campaign) : `${progress}%`}</span>
      <span class="campaign-expand-chevron" aria-hidden="true">▾</span>
    </summary>
    <div class="campaign-expand-body">
      <Amounts campaign={campaign} />
      <p class="campaign-card-note">{campaign.donors > 0 ? `${campaign.donors} donatur.` : 'Belum ada donatur.'}</p>
      {cta && <div class="campaign-expand-actions">
        <a class="button" href={`${campaignPath(campaign.slug)}#donate`}>Donasi</a>
        <a class="button button-outline" href={campaignPath(campaign.slug)}>Lihat cerita</a>
      </div>}
    </div>
  </details>
}

/** The four layouts' wrapper. `columns`/`mobileColumns` apply to the grid only; a slider keeps one row. */
export function CampaignList({ campaigns, style, columns = 3, mobileColumns = 1, cta = false }: {
  campaigns: PublicCampaignCard[]
  style: 'grid' | 'list' | 'slider' | 'expandable'
  columns?: number
  mobileColumns?: number
  cta?: boolean
}) {
  if (campaigns.length === 0) {
    return <div class="beranda-empty">
      <p class="beranda-empty-title">Tidak ada kampanye yang cocok</p>
      <p class="beranda-empty-note">Coba kategori lain atau kata kunci yang berbeda.</p>
    </div>
  }
  if (style === 'list') return <div class="listing-list">{campaigns.map(card => <Row campaign={card} key={card.slug} />)}</div>
  if (style === 'slider') return <div class="listing-slider">{campaigns.map(card => <Card campaign={card} key={card.slug} />)}</div>
  if (style === 'expandable') return <div class="listing-expand">{campaigns.map(card => <Expandable campaign={card} cta={cta} key={card.slug} />)}</div>
  return <div class="listing-grid" style={`--listing-cols:${columns};--listing-cols-mobile:${mobileColumns}`}>
    {campaigns.map(card => <Card campaign={card} key={card.slug} />)}
  </div>
}

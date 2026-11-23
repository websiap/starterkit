/**
 * The campaign listing's grid cards (the prototype's `pub-beranda.html`): server-rendered and link-driven, so the
 * listing works without JavaScript.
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

/** A card: cover, category, title, progress. On phones the listing's cards lie flat (cover beside the text) so a
 *  screen shows several campaigns; the "Pilihan" strip keeps them upright. */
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

/** The listing's cards, or a note when nothing matches. */
export function CampaignList({ campaigns }: { campaigns: PublicCampaignCard[] }) {
  if (campaigns.length === 0) {
    return <div class="beranda-empty">
      <p class="beranda-empty-title">Tidak ada kampanye yang cocok</p>
      <p class="beranda-empty-note">Coba kategori lain atau kata kunci yang berbeda.</p>
    </div>
  }
  return <div class="listing-grid">
    {campaigns.map(card => <Card campaign={card} key={card.slug} />)}
  </div>
}

/** The featured campaigns as a strip that scrolls sideways (snapping card by card), above the full listing. */
export function FeaturedStrip({ campaigns }: { campaigns: PublicCampaignCard[] }) {
  if (campaigns.length === 0) return null
  return <section class="beranda-featured" aria-labelledby="beranda-featured-title">
    <h2 id="beranda-featured-title">Pilihan</h2>
    <div class="featured-strip">
      {campaigns.map(card => <Card campaign={card} key={card.slug} />)}
    </div>
  </section>
}

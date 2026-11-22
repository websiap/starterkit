import { PublicLayout } from '@/public/layout'
import { showDeadline, type PublicCampaign } from '@/features/donations/contract'
import { displayAmount } from '@/features/donations/money'

/**
 * The public campaign page at its short link, as far as phase 2 has built it: what the campaign is, its target,
 * deadline and location. The story, updates and the donate button arrive with the later slices of phase 2 and 3.
 * Hono JSX escapes every value; the layout and classes come from src/project/public.css.
 */
export function CampaignDetail({ campaign }: { campaign: PublicCampaign }) {
  return <PublicLayout><main class="campaign-page">
    <p class="eyebrow">{campaign.category}</p>
    <h1>{campaign.title}</h1>
    <p class="campaign-meta">
      {campaign.status === 'archived' && <span class="campaign-closed">Kampanye ini sudah diarsipkan. </span>}
      Target {campaign.target ? displayAmount(BigInt(campaign.target), campaign.currency) : 'tanpa target'}
      {campaign.deadline && <> · Berakhir {showDeadline(campaign.deadline)}</>}
    </p>
    {campaign.location && <p class="campaign-location">{campaign.location}
      {campaign.locationUrl && <> · <a href={campaign.locationUrl} rel="noopener noreferrer nofollow" target="_blank">Lihat di peta</a></>}
    </p>}
    <p class="campaign-note">Penggalangan dana belum dibuka.</p>
  </main></PublicLayout>
}

/** @jsxImportSource hono/jsx */
// Pieces of the public campaign page: the closed note, the donation box's config, and the donor list.
import type { PublicCampaign, PublicDonation } from '@/features/donations/contract'
import { timeAgo } from '@/features/donations/contract'
import { displayAmount, parseAmount } from '@/features/donations/money'

/** Why a campaign takes no donation, or null while it does: archived, or past its deadline. */
export const closedNote = (campaign: PublicCampaign) => campaign.status === 'archived'
  ? 'Kampanye ini sudah diarsipkan dan tidak menerima donasi baru.'
  : campaign.ended ? 'Kampanye ini sudah berakhir dan tidak menerima donasi baru.' : null

/** The donation box's data, for the client entry. `<` is escaped so a value can never close the tag. */
export const boxConfig = (campaign: PublicCampaign, turnstileSiteKey = '') => JSON.stringify({
  id: campaign.id, slug: campaign.slug, currency: campaign.currency, form: campaign.form, closed: campaign.status === 'archived' || campaign.ended,
  banks: campaign.banks, turnstileSiteKey,
}).replace(/</g, '\\u003c')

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

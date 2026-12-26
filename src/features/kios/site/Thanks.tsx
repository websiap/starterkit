// `/terima-kasih` (SPEC 20): opened once by a paid order's page when tracking is allowed there. site/lacak.ts fills in
// the product's message and counts the purchase; without either it only says thanks.
import type { Profile } from '../contract'
import { Back } from './Order'

export const ThanksView = ({ profile, name }: { profile: Profile; name: string }) => <>
  <Back href="/" profile={profile} name={name} />
  <section class="k-card k-thanks">
    <h1>Terima kasih, pembayaran diterima.</h1>
    <p>File dan link produk ada di Area Pembeli. Masuk dengan email yang Anda pakai saat membeli.</p>
    <p class="k-message" id="k-thanks-message" hidden />
    <a class="k-cta" href="/member">Buka Area Pembeli</a>
    <button type="button" class="k-link" id="k-thanks-back" hidden>Kembali ke pesanan</button>
  </section>
  <p class="k-foot">dibuat dengan Kioslink</p>
</>

import { describe, expect, it } from 'vitest'
import { donationDonor, type DonationDonor } from './contract'
import { DEFAULT_DONOR, DEFAULT_TEXTS, type FormSpec } from './form-meta'

const form = (over: Partial<FormSpec> = {}): FormSpec => ({
  type: 'bebas', config: { kind: 'bebas', min: 10_000, max: 50_000_000, suggest: null },
  donor: { ...DEFAULT_DONOR }, fields: [], formula: null, texts: { ...DEFAULT_TEXTS }, ...over,
})

const guest = { loggedIn: false, currency: 'IDR' as const }
const member = { loggedIn: true, currency: 'IDR' as const }

const good = {
  salutation: 'Bapak', name: 'Hadi', whatsapp: '0812-3456-7890', email: '', anonim: false, prayer: 'Semoga bermanfaat', answers: {},
}

describe("the donation's donor side (INVENTORY 3.10–3.12, DESIGN §3)", () => {
  it("accepts a guest's contact and normalizes the number", () => {
    const result = donationDonor(form(), good, guest)
    expect(result).toMatchObject({ name: 'Hadi', whatsapp: '6281234567890', salutation: 'Bapak', prayer: 'Semoga bermanfaat' })
  })

  it("keeps every value inside the form's own options", () => {
    // A salutation the form does not offer, an anonymous flag it switched off, a prayer it does not ask for and an
    // email it does not collect are each refused, not silently kept.
    expect(donationDonor(form(), { ...good, salutation: 'Tuan' }, guest)).toMatchObject({ error: 'Sapaan tidak tersedia.' })
    expect(donationDonor(form({ donor: { ...DEFAULT_DONOR, sapaan: false } }), { ...good, salutation: 'Bapak' }, guest))
      .toMatchObject({ error: 'Sapaan tidak tersedia.' })
    expect(donationDonor(form({ donor: { ...DEFAULT_DONOR, anonim: false } }), { ...good, anonim: true }, guest))
      .toMatchObject({ error: 'Donasi anonim tidak tersedia di formulir ini.' })
    expect(donationDonor(form({ donor: { ...DEFAULT_DONOR, doa: false } }), { ...good, prayer: 'Doa' }, guest))
      .toMatchObject({ error: 'Doa tidak tersedia di formulir ini.' })
    expect(donationDonor(form({ donor: { ...DEFAULT_DONOR, email: false } }), { ...good, email: 'hadi@example.com' }, guest))
      .toMatchObject({ error: 'Email tidak tersedia di formulir ini.' })
    expect(donationDonor(form(), { ...good, prayer: 'a'.repeat(281) }, guest)).toMatchObject({ error: 'Doa maksimal 280 karakter.' })
  })

  it("requires the guest's name and a valid WhatsApp number, and the email only a valid one", () => {
    expect(donationDonor(form(), { ...good, name: ' ' }, guest)).toMatchObject({ error: 'Isi nama (maks. 120 karakter).' })
    expect(donationDonor(form(), { ...good, whatsapp: '12345' }, guest)).toMatchObject({ error: 'Isi nomor WhatsApp yang valid, misalnya 0812 3456 7890.' })
    expect(donationDonor(form({ donor: { ...DEFAULT_DONOR, email: true } }), { ...good, email: 'bukan-email' }, guest))
      .toMatchObject({ error: 'Email tidak valid. Kosongkan bila tidak ada.' })
    // An unknown key in the payload is a client bug, not a place to smuggle data.
    expect(donationDonor(form(), { ...good, address: 'x' }, guest)).toMatchObject({ error: 'Isi data donatur.' })
  })

  it('validates the custom fields against their types and required flags', () => {
    const fields = [
      { label: 'Jumlah pohon', type: 'angka' as const, req: true, options: [] },
      { label: 'Nama pembibitan', type: 'teks' as const, req: false, options: [] },
      { label: 'Waktu penyerahan', type: 'pilihan' as const, req: true, options: ['Ramadhan', 'Idul Fitri'] },
    ]
    const f = form({ fields })
    expect(donationDonor(f, { ...good, answers: {} }, guest)).toMatchObject({ error: 'Isi Jumlah pohon.' })
    expect(donationDonor(f, { ...good, answers: { jumlah_pohon: '10' } }, guest)).toMatchObject({ error: 'Isi Waktu penyerahan.' })
    expect(donationDonor(f, { ...good, answers: { jumlah_pohon: '10', waktu_penyerahan: 'Lebaran' } }, guest))
      .toMatchObject({ error: 'Pilihan Waktu penyerahan tidak tersedia.' })
    expect(donationDonor(f, { ...good, answers: { jumlah_pohon: '1.5' } }, guest))
      .toMatchObject({ error: 'Isi Jumlah pohon dengan angka yang valid.' })
    const ok = donationDonor(f, {
      ...good, answers: { jumlah_pohon: '10', nama_pembibitan: 'Kebun Raya', waktu_penyerahan: 'Ramadhan' },
    }, guest) as DonationDonor
    expect(ok.answers).toEqual({ jumlah_pohon: '10', nama_pembibitan: 'Kebun Raya', waktu_penyerahan: 'Ramadhan' })
    // An answer for a field the form does not define is refused.
    expect(donationDonor(f, { ...good, answers: { jumlah_pohon: '10', waktu_penyerahan: 'Ramadhan', lain: 'x' } }, guest))
      .toMatchObject({ error: 'Isi data donatur.' })
  })

  it('a login-required form takes the contact from the account and asks a guest to sign in', () => {
    const f = form({ donor: { ...DEFAULT_DONOR, login: true } })
    expect(donationDonor(f, good, guest)).toMatchObject({ error: 'Masuk untuk berdonasi di formulir ini.', status: 403 })
    const result = donationDonor(f, good, member) as DonationDonor
    // The contact fields are empty: the checkout fills them from the party.
    expect(result).toEqual({ salutation: '', name: '', whatsapp: '', email: '', anonim: false, prayer: 'Semoga bermanfaat', answers: {} })
    // The optional answers still work under login.
    expect(donationDonor(f, { ...good, anonim: true }, member)).toMatchObject({ anonim: true })
  })
})

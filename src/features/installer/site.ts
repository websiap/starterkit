// What only the owner of WebSIAP can say: the WhatsApp help, who runs the site, and the facts of its legal pages. An admin
// fills it in (settings.ts); until then the part that needs it stays off every page. Pure: shared by the settings form,
// the Durable Object, and the pages.

/** An https address without a user name or password in it. */
export function isHttpsUrl(value: string): boolean {
  if (value.length > 200 || /\s/.test(value) || !value.startsWith('https://')) return false
  const url = URL.parse(value)
  return !!url && !url.username && !url.password
}

/** `0812-3456-7890`, `+62 812…`, or `62812…` as `62812…`; null when it is not an Indonesian mobile number. */
export function whatsappDigits(typed: string): string | null {
  if (!/^[+\d\s().-]+$/.test(typed)) return null
  const number = typed.replace(/\D/g, '').replace(/^0/, '62')
  return /^628\d{7,12}$/.test(number) ? number : null
}

export type SiteValues = {
  whatsappOn: boolean; whatsappNumber: string; whatsappMessage: string; whatsappHours: string; whatsappRetentionDays: number
  ownerName: string; ownerCity: string; contactEmail: string; aboutStory: string
  privacyOn: boolean; termsOn: boolean; backupRetentionDays: number
  licenseName: string; licenseUrl: string; sourceUrl: string
}

/** Nothing filled in. */
export const NO_SITE_VALUES: SiteValues = {
  whatsappOn: false, whatsappNumber: '', whatsappMessage: '', whatsappHours: '', whatsappRetentionDays: 0,
  ownerName: '', ownerCity: '', contactEmail: '', aboutStory: '', privacyOn: false, termsOn: false, backupRetentionDays: 0,
  licenseName: '', licenseUrl: '', sourceUrl: '',
}

export type SiteInfo = {
  /** The WhatsApp help, or null: then no page may show or name it. `number` is ready for wa.me. */
  help: { number: string; message: string; hours: string | null } | null
  owner: { name: string; email: string; city: string | null } | null
  /** Text of Tentang & Kontak, or null: that page does not exist yet. */
  about: string | null
  /** How long downloaded backups of WebSIAP's own database are kept; null while undecided. */
  backupDays: number | null
  /** Whether the pages exist: published by an admin, and nothing they must say is missing. */
  privacy: { backupDays: number; chatDays: number | null } | null
  terms: boolean
  license: { name: string; url: string | null } | null
  /** Where anybody can read the code, or null when it is not public. */
  sourceUrl: string | null
}

/** What the pages may use: a part is null until everything it needs is filled in. */
export function siteInfoOf(values: SiteValues): SiteInfo {
  const number = values.whatsappOn ? whatsappDigits(values.whatsappNumber) : null
  const owner = values.ownerName && values.contactEmail ? { name: values.ownerName, email: values.contactEmail, city: values.ownerCity || null } : null
  return {
    help: number && values.whatsappMessage ? { number, message: values.whatsappMessage, hours: values.whatsappHours || null } : null,
    owner,
    about: owner && values.aboutStory ? values.aboutStory : null,
    backupDays: values.backupRetentionDays || null,
    privacy: values.privacyOn && owner && values.backupRetentionDays > 0 ? { backupDays: values.backupRetentionDays, chatDays: values.whatsappRetentionDays || null } : null,
    terms: values.termsOn && !!owner,
    license: values.licenseName ? { name: values.licenseName, url: values.licenseUrl || null } : null,
    sourceUrl: values.sourceUrl || null,
  }
}

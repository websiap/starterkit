// Portal values that GoBiz changes without notice. An admin edits them in /admin/settings (section "GoBiz") when logins start
// failing; no deploy is needed. They were the Worker vars GOBIZ_APP_VERSION and GOBIZ_AUTH_BASE. The login routes read them
// through `gobizConfig` (RPC on the bridge object) and the poller reads them inside it, so a change applies to the next call.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

/** Credentials go to this host, so only https is accepted. */
const httpsUrl = (value: string) => {
  try {
    return new URL(value).protocol === 'https:' ? null : 'Gunakan alamat yang diawali https://'
  } catch {
    return 'Alamat tidak valid. Contoh: https://api.gobiz.co.id'
  }
}

const declaration = defineSettings({
  sections: [{
    id: 'gobiz',
    title: 'GoBiz',
    description: 'Nilai portal GoBiz yang berubah tanpa pemberitahuan. Ubah di sini ketika login ke GoBiz mulai gagal; berlaku untuk login dan polling berikutnya.',
    order: 300,
  }],
  settings: {
    'gobiz.authBase': {
      section: 'gobiz',
      type: 'text',
      label: 'Host login GoBiz',
      description: 'Host untuk panggilan /goid/* (login dan token). Biasanya https://api.gobiz.co.id; portal di browser memakai https://portal.gofoodmerchant.co.id sejak 2026-10. Coba yang lain jika login ditolak.',
      default: 'https://api.gobiz.co.id',
      required: true,
      maxLength: 200,
      validate: httpsUrl,
    },
    'gobiz.appVersion': {
      section: 'gobiz',
      type: 'text',
      label: 'Versi aplikasi portal (X-AppVersion)',
      description: 'Build id portal GoBiz yang dikirim pada panggilan login dan token. Naikkan jika login mulai gagal; nilai terbaru terlihat pada header X-AppVersion di browser portal.',
      default: 'platform-v3.128.0-a941d748',
      required: true,
      maxLength: 100,
      pattern: /^[A-Za-z0-9._+-]+$/,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

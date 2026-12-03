// The AI provider all products share (docs/feedback/SPEC.md, "Settings"): any OpenAI-compatible chat-completions API
// with tool calling. Empty means the AI is off for every product. Edited in Admin > Pengaturan (section "Asisten AI");
// `/admin/feedback/ai` shows the state, tests the connection, and links there.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const httpUrl = (value: string) => {
  if (!value) return null
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:' ? null : 'Gunakan alamat yang diawali https:// (atau http:// untuk server lokal).'
  } catch {
    return 'Alamat tidak valid. Contoh: https://api.openai.com/v1'
  }
}

const declaration = defineSettings({
  sections: [{
    id: 'feedback-ai',
    title: 'Asisten AI',
    description: 'Penyedia model untuk asisten di widget semua produk. Harus kompatibel dengan OpenAI (chat completions) dan mendukung tool calling. Kosong: asisten mati, semua percakapan langsung ke tim.',
    order: 450,
  }],
  settings: {
    'feedback.aiBaseUrl': {
      section: 'feedback-ai',
      type: 'text',
      label: 'Base URL API',
      description: 'Tanpa /chat/completions. Contoh: https://api.openai.com/v1.',
      default: '',
      maxLength: 300,
      validate: httpUrl,
    },
    'feedback.aiApiKey': {
      section: 'feedback-ai',
      type: 'secret',
      label: 'API key',
      description: 'Hanya server yang bisa membaca.',
    },
    'feedback.aiModel': {
      section: 'feedback-ai',
      type: 'text',
      label: 'Model bawaan',
      description: 'Dipakai produk yang tidak memilih modelnya sendiri.',
      default: '',
      maxLength: 200,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

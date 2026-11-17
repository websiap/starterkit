// How the assistant reaches its model. An admin edits these in /admin/settings (section "AI"); the Chat object reads them
// through `aiConfig` (ai/server.ts) at the start of every turn, so a change applies to the next message without a deploy.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

// Empty is allowed: it is the default, and means the admin has not named a provider yet (the chat then says the AI is not configured).
const httpUrl = (value: string) => {
  if (!value) return null
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:' ? null : 'Gunakan alamat yang diawali https:// (atau http:// untuk server lokal).'
  } catch {
    return 'Alamat tidak valid. Contoh: https://api.example.com/v1'
  }
}

const declaration = defineSettings({
  sections: [{
    id: 'ai',
    title: 'AI',
    description: 'Penyedia model untuk asisten. Harus kompatibel dengan OpenAI (chat completions) dan mendukung tool calling; input gambar dipakai untuk membaca foto resep. Perubahan berlaku mulai pesan berikutnya.',
    order: 400,
  }],
  settings: {
    'ai.baseUrl': {
      section: 'ai',
      type: 'text',
      label: 'Base URL API',
      description: 'Alamat endpoint yang kompatibel dengan OpenAI, tanpa /chat/completions. Contoh: https://api.example.com/v1. Asisten baru bisa menjawab setelah ini dan API key diisi.',
      default: '', // the admin's own provider: nothing is assumed
      maxLength: 300,
      validate: httpUrl,
    },
    'ai.apiKey': {
      section: 'ai',
      type: 'secret',
      label: 'API key',
      description: 'Hanya backend yang bisa membaca. Variabel environment AI_API_KEY, jika diatur, menang atas isian ini.',
      env: 'AI_API_KEY',
    },
    'ai.model': {
      section: 'ai',
      type: 'text',
      label: 'Model',
      description: 'Nama model di penyedia di atas.',
      default: 'cx/gpt-6-luna',
      required: true,
      maxLength: 200,
    },
    'ai.maxTokens': {
      section: 'ai',
      type: 'number',
      label: 'Maksimum token jawaban',
      description: 'Batas panjang satu jawaban model.',
      default: 16_000,
      min: 256,
      max: 200_000,
      integer: true,
    },
    'ai.contextWindow': {
      section: 'ai',
      type: 'number',
      label: 'Jendela konteks (token)',
      description: 'Ukuran konteks model, sesuai dokumentasi penyedia.',
      default: 272_000,
      min: 1_000,
      max: 10_000_000,
      integer: true,
    },
    'ai.maxRetries': {
      section: 'ai',
      type: 'number',
      label: 'Percobaan ulang',
      description: 'Berapa kali permintaan diulang jika gagal sebelum jawaban mulai (gangguan jaringan, 408/409/429, atau 5xx). Jeda antar percobaan sekitar 0,5 detik, 1 detik, lalu 2 detik.',
      default: 3,
      min: 0,
      max: 5,
      integer: true,
    },
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

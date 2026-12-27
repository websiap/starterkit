// Admin-editable settings for SapaBot. Pure module: no React, Hono, DB, or cloudflare:* imports.
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const httpUrl = (value: string) => {
  if (!value) return null
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:'
      ? null
      : 'Gunakan alamat yang diawali https:// (atau http:// untuk server lokal).'
  } catch {
    return 'Alamat URL tidak valid. Contoh: https://api.openai.com/v1'
  }
}

const declaration = defineSettings({
  sections: [
    {
      id: 'sapabot',
      title: 'SapaBot',
      description: 'Identitas bisnis, gaya bahasa, dan perilaku dasar asisten AI.',
      order: 200,
    },
    {
      id: 'sapabot-ai',
      title: 'Penyedia AI (BYO-LLM)',
      description: 'Atur kunci API penyedia AI Anda sendiri (Anthropic, OpenAI / kompatibel, atau xAI), model cadangan, dan batas biaya bulanan.',
      order: 210,
    },
    {
      id: 'sapabot-channels',
      title: 'Koneksi Kanal',
      description: 'Kredensial terenkripsi untuk Telegram, WhatsApp Cloud API (Meta), GOWA (go-whatsapp-web-multidevice), dan notifikasi pemilik.',
      order: 220,
    },
    {
      id: 'sapabot-calcom',
      title: 'Agenda Cal.com',
      description: 'Opsional: hubungkan Cal.com agar asisten bisa mengecek jadwal kosong dan membuat janji temu secara otomatis.',
      order: 230,
    },
  ],
  settings: {
    'sapabot.botName': {
      section: 'sapabot',
      type: 'text',
      label: 'Nama asisten',
      description: 'Nama yang dipakai bot saat menyapa pelanggan.',
      default: 'SapaBot',
      maxLength: 80,
    },
    'sapabot.businessName': {
      section: 'sapabot',
      type: 'text',
      label: 'Nama bisnis',
      description: 'Nama toko atau perusahaan Anda yang dikenal oleh asisten AI.',
      default: '',
      maxLength: 120,
    },
    'sapabot.niche': {
      section: 'sapabot',
      type: 'select',
      label: 'Jenis usaha (Niche Pack)',
      description: 'Menyesuaikan label prospek dan panduan perilaku bot dengan jenis usaha Anda.',
      default: 'umum',
      options: [
        { value: 'umum', label: 'Umum / Toko Online' },
        { value: 'kuliner', label: 'Kuliner / Restoran / Kafe' },
        { value: 'klinik', label: 'Klinik / Kesehatan / Kecantikan' },
        { value: 'properti', label: 'Properti / Agen Rumah' },
        { value: 'jasa', label: 'Jasa / Agensi / Servis' },
      ],
    },
    'sapabot.businessContext': {
      section: 'sapabot',
      type: 'textarea',
      label: 'Profil & konteks bisnis',
      description: 'Ringkasan produk/jasa, jam operasional, lokasi, dan info penting yang selalu diketahui bot.',
      default: '',
      maxLength: 8000,
    },
    'sapabot.tone': {
      section: 'sapabot',
      type: 'select',
      label: 'Gaya bahasa',
      description: 'Nada bicara asisten saat membalas pelanggan.',
      default: 'ramah',
      options: [
        { value: 'ramah', label: 'Ramah & hangat' },
        { value: 'profesional', label: 'Profesional & formal' },
        { value: 'santai', label: 'Santai & akrab' },
      ],
    },
    'sapabot.botLanguage': {
      section: 'sapabot',
      type: 'select',
      label: 'Bahasa utama bot',
      default: 'id',
      options: [
        { value: 'id', label: 'Bahasa Indonesia' },
        { value: 'en', label: 'English' },
      ],
    },
    'sapabot.botPaused': {
      section: 'sapabot',
      type: 'boolean',
      label: 'Jeda bot secara global',
      description: 'Jika aktif, pesan masuk tetap tercatat di kotak masuk tetapi bot tidak membalas otomatis.',
      default: false,
    },
    'sapabot.bufferSeconds': {
      section: 'sapabot',
      type: 'number',
      label: 'Jeda gabung pesan (detik)',
      description: 'Menunggu pesan beruntun dari pelanggan sebelum diproses sekaligus oleh AI.',
      default: 15,
      min: 1,
      max: 60,
      integer: true,
    },
    'sapabot.maxChunks': {
      section: 'sapabot',
      type: 'number',
      label: 'Maksimum gelembung balasan',
      description: 'Jumlah maksimal pecahan pesan per balasan agar terasa natural seperti chat manusia.',
      default: 3,
      min: 1,
      max: 5,
      integer: true,
    },
    'sapabot.interChunkDelayMs': {
      section: 'sapabot',
      type: 'number',
      label: 'Jeda antar gelembung (ms)',
      description: 'Jeda pengiriman antar pecahan pesan dalam milidetik.',
      default: 800,
      min: 0,
      max: 5000,
      integer: true,
    },
    'sapabot.escalationKeywords': {
      section: 'sapabot',
      type: 'textarea',
      label: 'Kata kunci eskalasi ke manusia',
      description: 'Pelanggan yang menulis salah satunya diteruskan ke tim Anda. Pisahkan dengan koma.',
      default: [
        'refund', 'komplain',
        ...['admin', 'cs', 'manusia'].map(who => `bicara ${who}`),
        ...['admin', 'cs', 'manusia', 'orang'].flatMap(who =>
          ['bicara sama', 'bicara dengan', 'ngomong sama', 'ngobrol sama'].map(say => `${say} ${who}`)),
        ...['admin', 'cs', 'manusia'].flatMap(who => ['hubungi', 'panggil', 'minta', 'sambungkan ke'].map(say => `${say} ${who}`)),
        'admin dong', 'cs dong', 'customer service',
      ].join(', '),
      maxLength: 2000,
    },
    'sapabot.fallbackMessage': {
      section: 'sapabot',
      type: 'textarea',
      label: 'Pesan saat tidak ada jawaban',
      description: 'Dikirim bila tidak ada balasan otomatis yang cocok dan AI tidak tersedia. Tim Anda mendapat tiketnya.',
      default: 'Maaf, kami belum bisa menjawab pesan ini secara otomatis. Tim kami akan membalas secepatnya.',
      required: true,
      maxLength: 500,
    },
    'sapabot.customInstructions': {
      section: 'sapabot',
      type: 'textarea',
      label: 'Instruksi tambahan',
      description: 'Aturan khusus yang ditambahkan ke prompt bawaan (tidak mengganti profil bisnis).',
      default: '',
      maxLength: 4000,
    },
    'sapabot.systemPromptOverride': {
      section: 'sapabot',
      type: 'textarea',
      label: 'Override system prompt (lanjutan)',
      description: 'Kosongkan untuk memakai prompt otomatis. Jika diisi, menggantikan seluruh prompt dasar.',
      default: '',
      maxLength: 10000,
    },
    'sapabot.disabledTools': {
      section: 'sapabot',
      type: 'text',
      label: 'Tool nonaktif',
      default: '',
      maxLength: 500,
      hidden: true,
    },
    'sapabot.autonomyLevel': {
      section: 'sapabot',
      type: 'select',
      label: 'Mode otonomi perbaikan AI',
      description: 'Manual menunggu persetujuan Anda. Kopilot menerapkan perbaikan yang aman setelah analisis malam, jadi hanya bekerja kalau analisis malam menyala.',
      default: 'manual',
      options: [
        { value: 'manual', label: 'Manual (tinjau dulu)' },
        { value: 'copilot', label: 'Kopilot (otomatis terapkan yang aman)' },
      ],
    },
    'sapabot.nightlyAnalysis': {
      section: 'sapabot',
      type: 'boolean',
      label: 'Analisis otomatis setiap malam',
      description: 'Memakai kunci AI Anda untuk menilai sampai 30 percakapan per malam dan menyusun usulan perbaikan. Ini biasanya berbayar, dihitung di Biaya AI, dan berhenti saat batas biaya tercapai.',
      default: false,
    },
    'sapabot.nightlyHourWib': {
      section: 'sapabot',
      type: 'number',
      label: 'Jam jadwal harian (WIB, 0–23)',
      description: 'Jam untuk menghapus pesan yang lebih dari 90 hari, dan untuk analisis malam kalau Anda menyalakannya. Percakapan dengan tiket terbuka tidak dihapus. Nama dan nomor pelanggan, prospek, tiket, dan ringkasan tetap disimpan.',
      default: 2,
      min: 0,
      max: 23,
      integer: true,
    },
    'sapabot.dailyCampaignCap': {
      section: 'sapabot',
      type: 'number',
      label: 'Batas siaran harian (pesan / 24 jam)',
      description: 'Batas pengaman pengiriman kampanye (default 250 mengikuti Tier 1 WhatsApp agar nomor aman dari blokir).',
      default: 250,
      min: 10,
      max: 10000,
      integer: true,
    },
    'sapabot.followupEnabled': {
      section: 'sapabot',
      type: 'boolean',
      label: 'Aktifkan tindak lanjut (follow-up) otomatis',
      description: 'Mengirim maksimal 1 pesan singkat ke prospek hangat yang diam 3–20 jam.',
      default: false,
    },
    'sapabot.learnedLessons': {
      section: 'sapabot',
      type: 'textarea',
      label: 'Pelajaran operasional aktif (JSON)',
      default: '[]',
      maxLength: 8000,
      hidden: true,
    },

    'sapabot.aiProvider': {
      section: 'sapabot-ai',
      type: 'select',
      label: 'Penyedia AI utama',
      description: 'Pilih penyedia utama atau biarkan Otomatis (mendeteksi dari Base URL / model).',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Otomatis' },
        { value: 'anthropic', label: 'Anthropic (Claude)' },
        { value: 'openai', label: 'OpenAI / Kompatibel' },
        { value: 'xai', label: 'xAI (Grok)' },
      ],
    },
    'sapabot.aiBaseUrl': {
      section: 'sapabot-ai',
      type: 'text',
      label: 'Base URL API (opsional)',
      description: 'Kosongkan untuk endpoint resmi. Isi jika memakai server kompatibel OpenAI atau Cloudflare AI Gateway.',
      default: '',
      maxLength: 300,
      validate: httpUrl,
    },
    'sapabot.aiApiKey': {
      section: 'sapabot-ai',
      type: 'secret',
      label: 'API key utama',
      description: 'Disimpan terenkripsi; hanya server yang bisa membaca.',
    },
    'sapabot.aiModelFast': {
      section: 'sapabot-ai',
      type: 'text',
      label: 'Model cepat / hemat (opsional)',
      description: 'Dipakai untuk percakapan rutin. Kosongkan untuk default penyedia.',
      default: '',
      maxLength: 120,
    },
    'sapabot.aiModelSmart': {
      section: 'sapabot-ai',
      type: 'text',
      label: 'Model pintar (opsional)',
      description: 'Dipakai otomatis untuk kasus rumit atau pelanggan yang frustrasi.',
      default: '',
      maxLength: 120,
    },
    'sapabot.aiModelOverride': {
      section: 'sapabot-ai',
      type: 'select',
      label: 'Mode pemilihan tier',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Otomatis (hemat → pintar saat perlu)' },
        { value: 'fast', label: 'Selalu hemat (fast)' },
        { value: 'smart', label: 'Selalu pintar (smart)' },
      ],
    },
    'sapabot.aiTemperature': {
      section: 'sapabot-ai',
      type: 'number',
      label: 'Temperature',
      description: '0 = sangat konsisten, 1 = lebih kreatif.',
      default: 0.4,
      min: 0,
      max: 1,
    },
    'sapabot.aiMonthlyBudgetUsd': {
      section: 'sapabot-ai',
      type: 'number',
      label: 'Batas biaya AI bulanan (USD)',
      description: 'Isi 0 untuk tanpa batas. Semua pemakaian kunci AI dihitung: jawaban, analisis, saran balasan, dan uji bot.',
      default: 0,
      min: 0,
      max: 10000,
    },
    'sapabot.aiOverBudget': {
      section: 'sapabot-ai',
      type: 'select',
      label: 'Saat batas biaya AI tercapai',
      description: 'Untuk jawaban ke pelanggan. Balasan otomatis tetap jalan pada kedua pilihan. Bila AI dihentikan, pesan lain mendapat "Pesan saat tidak ada jawaban". Analisis, pencarian perbaikan, dan tindak lanjut otomatis selalu berhenti.',
      default: 'economy',
      options: [
        { value: 'economy', label: 'Pakai model hemat' },
        { value: 'stop', label: 'Hentikan AI' },
      ],
    },
    'sapabot.aiFallbackProvider': {
      section: 'sapabot-ai',
      type: 'select',
      label: 'Penyedia AI cadangan (failover)',
      description: 'Dipakai otomatis jika penyedia utama gagal atau terkena rate limit.',
      default: 'none',
      options: [
        { value: 'none', label: 'Tidak ada' },
        { value: 'anthropic', label: 'Anthropic (Claude)' },
        { value: 'openai', label: 'OpenAI / Kompatibel' },
        { value: 'xai', label: 'xAI (Grok)' },
      ],
    },
    'sapabot.aiFallbackBaseUrl': {
      section: 'sapabot-ai',
      type: 'text',
      label: 'Base URL cadangan (opsional)',
      default: '',
      maxLength: 300,
      validate: httpUrl,
    },
    'sapabot.aiFallbackApiKey': {
      section: 'sapabot-ai',
      type: 'secret',
      label: 'API key cadangan',
      description: 'Disimpan terenkripsi; hanya dipakai saat failover.',
    },
    'sapabot.aiGatewayToken': {
      section: 'sapabot-ai',
      type: 'secret',
      label: 'Token Cloudflare AI Gateway (opsional)',
      description: 'Dikirim sebagai header cf-aig-authorization bila Base URL memakai AI Gateway.',
    },
    'sapabot.semanticSearch': {
      section: 'sapabot-ai',
      type: 'boolean',
      label: 'Aktifkan pencarian semantik (Vectorize)',
      description: 'Menggabungkan pencarian FTS5 lokal dengan Cloudflare Workers AI & Vectorize. Memerlukan binding remote saat deploy.',
      default: false,
    },

    // Channels: Telegram
    'sapabot.telegramBotToken': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'Telegram Bot Token',
      description: 'Diisi lewat Koneksi Kanal, yang memeriksanya dan mendaftarkan alamat aplikasi ini di Telegram.',
      hidden: true,
    },
    'sapabot.telegramWebhookSecret': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'Telegram Webhook Secret',
      description: 'Dibuat sendiri oleh aplikasi saat bot dihubungkan.',
      hidden: true,
    },
    'sapabot.ownerTelegramChatId': {
      section: 'sapabot-channels',
      type: 'text',
      label: 'Telegram Chat ID Pemilik (untuk alert)',
      description: 'Tujuan notifikasi handoff tiket, watchdog error, dan alert koneksi GOWA terputus.',
      default: '',
      maxLength: 64,
    },

    // Channels: WhatsApp Cloud API (Meta)
    'sapabot.waPhoneNumberId': {
      section: 'sapabot-channels',
      type: 'text',
      label: 'WhatsApp Phone Number ID',
      description: 'Phone Number ID dari Meta App Dashboard (bukan nomor telepon).',
      default: '',
      maxLength: 64,
    },
    'sapabot.waAccessToken': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'WhatsApp Access Token',
      description: 'System User Access Token (WABA) untuk mengirim balasan dan mengunduh media masuk.',
    },
    'sapabot.waVerifyToken': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'WhatsApp Webhook Verify Token',
      description: 'Token bebas yang Anda daftarkan di Meta Webhook untuk verifikasi GET.',
    },
    'sapabot.waAppSecret': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'WhatsApp App Secret',
      description: 'Dipakai memverifikasi tanda tangan X-Hub-Signature-256 pada setiap webhook Meta.',
    },

    // Channels: GOWA (go-whatsapp-web-multidevice)
    'sapabot.gowaBaseUrl': {
      section: 'sapabot-channels',
      type: 'text',
      label: 'GOWA Base URL',
      description: 'Alamat server go-whatsapp-web-multidevice Anda. Contoh: https://wa.domainanda.com',
      default: '',
      maxLength: 300,
      validate: httpUrl,
    },
    'sapabot.gowaUsername': {
      section: 'sapabot-channels',
      type: 'text',
      label: 'GOWA Basic Auth Username (opsional)',
      default: '',
      maxLength: 100,
    },
    'sapabot.gowaPassword': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'GOWA Basic Auth Password (opsional)',
    },
    'sapabot.gowaDeviceId': {
      section: 'sapabot-channels',
      type: 'text',
      label: 'GOWA Device ID (opsional)',
      description: 'Dikirim di header X-Device-Id jika server GOWA memakai multi-device.',
      default: '',
      maxLength: 100,
    },
    'sapabot.gowaWebhookSecret': {
      section: 'sapabot-channels',
      type: 'secret',
      label: 'GOWA Webhook Secret',
      description: 'Harus sama dengan WHATSAPP_WEBHOOK_SECRET di server GOWA untuk verifikasi HMAC.',
    },

    // Owner Email Alert
    'sapabot.ownerEmail': {
      section: 'sapabot-channels',
      type: 'text',
      label: 'Email Pemilik (notifikasi handoff)',
      description: 'Dikirim lewat pengaturan SMTP starterkit saat bot membuat tiket eskalasi.',
      default: '',
      maxLength: 160,
    },

    // Cal.com
    'sapabot.calcomApiKey': {
      section: 'sapabot-calcom',
      type: 'secret',
      label: 'Cal.com API Key',
      description: 'API key dari akun Cal.com Anda (cal_...).',
    },
    'sapabot.calcomEventTypeId': {
      section: 'sapabot-calcom',
      type: 'text',
      label: 'Event Type ID bawaan',
      description: 'ID numerik event type Cal.com bawaan.',
      default: '',
      maxLength: 32,
    },
    'sapabot.calcomEventTypes': {
      section: 'sapabot-calcom',
      type: 'textarea',
      label: 'Peta layanan → Event Type ID (JSON opsional)',
      description: 'Contoh: {"konsultasi": 12345, "demo": 67890}',
      default: '',
      maxLength: 2000,
    },
    'sapabot.calcomTimeZone': {
      section: 'sapabot-calcom',
      type: 'text',
      label: 'Zona waktu jadwal',
      default: 'Asia/Jakarta',
      maxLength: 64,
    },
  },
})

export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

export type ReciterSeedRow = {
  id: string
  slug: string
  name: string
  audio_base_url: string
  quran_com_id: number | null
}

// Per-verse MP3 URLs follow EveryAyah format: `${audio_base_url}/${SSS}${AAA}.mp3` (e.g. 003185.mp3).
// `quran_com_id` enables exact word-by-word timing via Quran.com API v4 in Video mode.
export const INITIAL_RECITERS: readonly ReciterSeedRow[] = [
  {
    id: 'r-alafasy',
    slug: 'alafasy',
    name: 'Mishary Rasyid Alafasy',
    audio_base_url: 'https://everyayah.com/data/Alafasy_128kbps',
    quran_com_id: 7,
  },
  {
    id: 'r-husary',
    slug: 'husary',
    name: 'Mahmoud Khalil Al-Husary',
    audio_base_url: 'https://everyayah.com/data/Husary_128kbps',
    quran_com_id: 6,
  },
  {
    id: 'r-sudais',
    slug: 'sudais',
    name: 'Abdurrahman As-Sudais',
    audio_base_url: 'https://everyayah.com/data/Abdurrahmaan_As-Sudais_192kbps',
    quran_com_id: 3,
  },
  {
    id: 'r-dussary',
    slug: 'yasser-ad-dussary',
    name: 'Yasser Ad-Dussary',
    audio_base_url: 'https://everyayah.com/data/Yasser_Ad-Dussary_128kbps',
    quran_com_id: null,
  },
  {
    id: 'r-muaiqly',
    slug: 'mahir-al-muaiqly',
    name: "Mahir al-Mu'aiqly",
    audio_base_url: 'https://everyayah.com/data/MaherAlMuaiqly128kbps',
    quran_com_id: null,
  },
  {
    id: 'r-abdulbasit',
    slug: 'abdulbasit-murattal',
    name: 'Abdul Basit Abdus Samad (Murattal)',
    audio_base_url: 'https://everyayah.com/data/Abdul_Basit_Murattal_192kbps',
    quran_com_id: 2,
  },
]

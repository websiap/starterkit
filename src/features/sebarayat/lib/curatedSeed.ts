import type { CuratedTheme } from '../contract'

export type CuratedSeedRow = {
  id: string
  surah: number
  from_ayah: number
  to_ayah: number
  theme: CuratedTheme
  title: string
}

// Curated verses that are complete in meaning across all 7 themes.
export const INITIAL_CURATED_VERSES: readonly CuratedSeedRow[] = [
  // Doa
  { id: 'c-doa-1', surah: 2, from_ayah: 201, to_ayah: 201, theme: 'doa', title: 'Kebaikan dunia dan akhirat' },
  { id: 'c-doa-2', surah: 3, from_ayah: 8, to_ayah: 8, theme: 'doa', title: 'Tetapkan hati di atas petunjuk' },
  { id: 'c-doa-3', surah: 14, from_ayah: 40, to_ayah: 41, theme: 'doa', title: 'Doa Nabi Ibrahim untuk keluarga & orang tua' },
  { id: 'c-doa-4', surah: 18, from_ayah: 10, to_ayah: 10, theme: 'doa', title: 'Doa Ashabul Kahfi memohon rahmat & petunjuk' },
  { id: 'c-doa-5', surah: 20, from_ayah: 25, to_ayah: 28, theme: 'doa', title: 'Lapangkan dada, mudahkan urusan' },
  { id: 'c-doa-6', surah: 25, from_ayah: 74, to_ayah: 74, theme: 'doa', title: 'Keluarga penyejuk pandangan mata' },
  { id: 'c-doa-7', surah: 59, from_ayah: 10, to_ayah: 10, theme: 'doa', title: 'Ampuni kami & jauhkan kedengkian hati' },
  // Sabar & Ujian
  { id: 'c-sabar-1', surah: 2, from_ayah: 153, to_ayah: 153, theme: 'sabar', title: 'Allah bersama orang-orang yang sabar' },
  { id: 'c-sabar-2', surah: 2, from_ayah: 155, to_ayah: 157, theme: 'sabar', title: 'Kabar gembira bagi orang yang sabar' },
  { id: 'c-sabar-3', surah: 2, from_ayah: 286, to_ayah: 286, theme: 'sabar', title: 'Allah tidak membebani di luar kesanggupan' },
  { id: 'c-sabar-4', surah: 94, from_ayah: 5, to_ayah: 6, theme: 'sabar', title: 'Bersama kesulitan ada kemudahan' },
  { id: 'c-sabar-5', surah: 103, from_ayah: 1, to_ayah: 3, theme: 'sabar', title: 'Saling menasihati dalam kebenaran & kesabaran' },
  // Harapan & Ampunan
  { id: 'c-harapan-1', surah: 39, from_ayah: 53, to_ayah: 53, theme: 'harapan', title: 'Jangan berputus asa dari rahmat Allah' },
  { id: 'c-harapan-2', surah: 4, from_ayah: 110, to_ayah: 110, theme: 'harapan', title: 'Allah Maha Pengampun bagi yang beristighfar' },
  { id: 'c-harapan-3', surah: 11, from_ayah: 90, to_ayah: 90, theme: 'harapan', title: 'Tuhanku Maha Penyayang lagi Maha Pengasih' },
  { id: 'c-harapan-4', surah: 2, from_ayah: 186, to_ayah: 186, theme: 'harapan', title: 'Sesungguhnya Aku dekat, mengabulkan doa' },
  { id: 'c-harapan-5', surah: 93, from_ayah: 3, to_ayah: 5, theme: 'harapan', title: 'Tuhanmu tidak meninggalkanmu' },
  // Syukur & Dzikir
  { id: 'c-syukur-1', surah: 14, from_ayah: 7, to_ayah: 7, theme: 'syukur', title: 'Jika bersyukur, pasti Aku tambah nikmat' },
  { id: 'c-syukur-2', surah: 13, from_ayah: 28, to_ayah: 28, theme: 'syukur', title: 'Dengan mengingat Allah hati menjadi tenang' },
  { id: 'c-syukur-3', surah: 2, from_ayah: 152, to_ayah: 152, theme: 'syukur', title: 'Ingatlah Aku, niscaya Aku mengingatmu' },
  { id: 'c-syukur-4', surah: 16, from_ayah: 18, to_ayah: 18, theme: 'syukur', title: 'Nikmat Allah tak terhitung jumlahnya' },
  { id: 'c-syukur-5', surah: 31, from_ayah: 12, to_ayah: 12, theme: 'syukur', title: 'Bersyukur untuk kebaikan diri sendiri' },
  // Tawakal
  { id: 'c-tawakal-1', surah: 65, from_ayah: 2, to_ayah: 3, theme: 'tawakal', title: 'Jalan keluar & rezeki tak terduga bagi yang bertawakal' },
  { id: 'c-tawakal-2', surah: 3, from_ayah: 159, to_ayah: 159, theme: 'tawakal', title: 'Apabila telah bertekad, bertawakallah kepada Allah' },
  { id: 'c-tawakal-3', surah: 3, from_ayah: 173, to_ayah: 173, theme: 'tawakal', title: 'Cukuplah Allah menjadi penolong kami' },
  { id: 'c-tawakal-4', surah: 33, from_ayah: 3, to_ayah: 3, theme: 'tawakal', title: 'Cukuplah Allah sebagai pemelihara' },
  { id: 'c-tawakal-5', surah: 9, from_ayah: 51, to_ayah: 51, theme: 'tawakal', title: 'Tidak menimpa kami kecuali yang Allah tetapkan' },
  // Akhlak & Keluarga
  { id: 'c-akhlak-1', surah: 17, from_ayah: 23, to_ayah: 24, theme: 'akhlak', title: 'Berbuat baik & doakan kedua orang tua' },
  { id: 'c-akhlak-2', surah: 41, from_ayah: 34, to_ayah: 34, theme: 'akhlak', title: 'Tolak keburukan dengan cara yang lebih baik' },
  { id: 'c-akhlak-3', surah: 49, from_ayah: 12, to_ayah: 12, theme: 'akhlak', title: 'Jauhi prasangka buruk dan ghibah' },
  { id: 'c-akhlak-4', surah: 31, from_ayah: 18, to_ayah: 19, theme: 'akhlak', title: 'Nasihat Luqman tentang kerendahan hati' },
  { id: 'c-akhlak-5', surah: 3, from_ayah: 134, to_ayah: 134, theme: 'akhlak', title: 'Menahan amarah dan memaafkan manusia' },
  // Ibadah & Akhirat
  { id: 'c-ibadah-1', surah: 3, from_ayah: 185, to_ayah: 185, theme: 'ibadah', title: 'Setiap yang bernyawa pasti merasakan mati' },
  { id: 'c-ibadah-2', surah: 51, from_ayah: 56, to_ayah: 56, theme: 'ibadah', title: 'Tujuan penciptaan jin dan manusia' },
  { id: 'c-ibadah-3', surah: 99, from_ayah: 7, to_ayah: 8, theme: 'ibadah', title: 'Balasan sekecil zarrah kebaikan & keburukan' },
  { id: 'c-ibadah-4', surah: 29, from_ayah: 45, to_ayah: 45, theme: 'ibadah', title: 'Salat mencegah perbuatan keji dan mungkar' },
  { id: 'c-ibadah-5', surah: 2, from_ayah: 255, to_ayah: 255, theme: 'ibadah', title: 'Ayat Kursi — keagungan Allah' },
]

import type { CuratedTheme } from '../contract'

export type CuratedSeedRow = {
  id: string
  surah: number
  from_ayah: number
  to_ayah: number
  theme: CuratedTheme
  title: string
}

// 91 curated verses of advice & prayer (13 per theme) that are complete in meaning.
export const INITIAL_CURATED_VERSES: readonly CuratedSeedRow[] = [
  // 1. Doa (13)
  { id: 'c-doa-01', surah: 2, from_ayah: 201, to_ayah: 201, theme: 'doa', title: 'Kebaikan dunia, akhirat, dan perlindungan dari neraka' },
  { id: 'c-doa-02', surah: 2, from_ayah: 250, to_ayah: 250, theme: 'doa', title: 'Limpahkan kesabaran dan kokohkan langkah kami' },
  { id: 'c-doa-03', surah: 3, from_ayah: 8, to_ayah: 8, theme: 'doa', title: 'Tetapkan hati di atas petunjuk' },
  { id: 'c-doa-04', surah: 3, from_ayah: 16, to_ayah: 16, theme: 'doa', title: 'Ampuni dosa dan lindungi dari azab neraka' },
  { id: 'c-doa-05', surah: 7, from_ayah: 23, to_ayah: 23, theme: 'doa', title: 'Doa taubat Nabi Adam memohon ampun & rahmat' },
  { id: 'c-doa-06', surah: 14, from_ayah: 40, to_ayah: 41, theme: 'doa', title: 'Doa Nabi Ibrahim untuk keluarga & orang tua' },
  { id: 'c-doa-07', surah: 17, from_ayah: 80, to_ayah: 80, theme: 'doa', title: 'Masukkan dan keluarkan kami dengan cara yang benar' },
  { id: 'c-doa-08', surah: 18, from_ayah: 10, to_ayah: 10, theme: 'doa', title: 'Doa Ashabul Kahfi memohon rahmat & petunjuk' },
  { id: 'c-doa-09', surah: 20, from_ayah: 25, to_ayah: 28, theme: 'doa', title: 'Lapangkan dada, mudahkan urusan' },
  { id: 'c-doa-10', surah: 20, from_ayah: 114, to_ayah: 114, theme: 'doa', title: 'Ya Tuhanku, tambahkanlah ilmu kepadaku' },
  { id: 'c-doa-11', surah: 21, from_ayah: 87, to_ayah: 87, theme: 'doa', title: 'Doa Nabi Yunus saat dalam kesulitan' },
  { id: 'c-doa-12', surah: 25, from_ayah: 74, to_ayah: 74, theme: 'doa', title: 'Keluarga penyejuk pandangan mata' },
  { id: 'c-doa-13', surah: 59, from_ayah: 10, to_ayah: 10, theme: 'doa', title: 'Ampuni kami & jauhkan kedengkian dari hati' },

  // 2. Sabar & ujian (13)
  { id: 'c-sabar-01', surah: 2, from_ayah: 45, to_ayah: 46, theme: 'sabar', title: 'Jadikan sabar dan salat sebagai penolong' },
  { id: 'c-sabar-02', surah: 2, from_ayah: 153, to_ayah: 153, theme: 'sabar', title: 'Allah bersama orang-orang yang sabar' },
  { id: 'c-sabar-03', surah: 2, from_ayah: 155, to_ayah: 157, theme: 'sabar', title: 'Kabar gembira bagi orang yang sabar menghadapi ujian' },
  { id: 'c-sabar-04', surah: 2, from_ayah: 216, to_ayah: 216, theme: 'sabar', title: 'Boleh jadi yang kamu benci itu baik bagimu' },
  { id: 'c-sabar-05', surah: 2, from_ayah: 286, to_ayah: 286, theme: 'sabar', title: 'Allah tidak membebani di luar kesanggupan' },
  { id: 'c-sabar-06', surah: 3, from_ayah: 139, to_ayah: 139, theme: 'sabar', title: 'Jangan lemah dan jangan bersedih hati' },
  { id: 'c-sabar-07', surah: 3, from_ayah: 200, to_ayah: 200, theme: 'sabar', title: 'Bersabarlah dan kuatkan kesabaranmu' },
  { id: 'c-sabar-08', surah: 11, from_ayah: 115, to_ayah: 115, theme: 'sabar', title: 'Allah tidak menyia-nyiakan pahala orang yang berbuat baik' },
  { id: 'c-sabar-09', surah: 16, from_ayah: 127, to_ayah: 128, theme: 'sabar', title: 'Bersabarlah; Allah bersama orang yang bertakwa' },
  { id: 'c-sabar-10', surah: 29, from_ayah: 2, to_ayah: 3, theme: 'sabar', title: 'Setiap orang beriman pasti diuji' },
  { id: 'c-sabar-11', surah: 39, from_ayah: 10, to_ayah: 10, theme: 'sabar', title: 'Pahala tanpa batas bagi orang-orang yang sabar' },
  { id: 'c-sabar-12', surah: 94, from_ayah: 5, to_ayah: 6, theme: 'sabar', title: 'Bersama kesulitan ada kemudahan' },
  { id: 'c-sabar-13', surah: 103, from_ayah: 1, to_ayah: 3, theme: 'sabar', title: 'Saling menasihati dalam kebenaran & kesabaran' },

  // 3. Harapan & ampunan (13)
  { id: 'c-harapan-01', surah: 2, from_ayah: 186, to_ayah: 186, theme: 'harapan', title: 'Sesungguhnya Aku dekat, mengabulkan doa' },
  { id: 'c-harapan-02', surah: 3, from_ayah: 135, to_ayah: 136, theme: 'harapan', title: 'Segera ingat Allah dan beristighfar saat khilaf' },
  { id: 'c-harapan-03', surah: 4, from_ayah: 110, to_ayah: 110, theme: 'harapan', title: 'Allah Maha Pengampun bagi yang memohon ampun' },
  { id: 'c-harapan-04', surah: 6, from_ayah: 54, to_ayah: 54, theme: 'harapan', title: 'Allah menetapkan kasih sayang atas diri-Nya' },
  { id: 'c-harapan-05', surah: 7, from_ayah: 156, to_ayah: 156, theme: 'harapan', title: 'Rahmat-Ku meliputi segala sesuatu' },
  { id: 'c-harapan-06', surah: 11, from_ayah: 90, to_ayah: 90, theme: 'harapan', title: 'Mohon ampun dan bertaubat; Tuhanku Maha Penyayang' },
  { id: 'c-harapan-07', surah: 12, from_ayah: 87, to_ayah: 87, theme: 'harapan', title: 'Jangan berputus asa dari rahmat Allah' },
  { id: 'c-harapan-08', surah: 15, from_ayah: 49, to_ayah: 50, theme: 'harapan', title: 'Kabarkan bahwa Akulah Yang Maha Pengampun lagi Penyayang' },
  { id: 'c-harapan-09', surah: 20, from_ayah: 82, to_ayah: 82, theme: 'harapan', title: 'Ampunan bagi yang bertaubat, beriman, dan beramal saleh' },
  { id: 'c-harapan-10', surah: 39, from_ayah: 53, to_ayah: 53, theme: 'harapan', title: 'Allah mengampuni dosa-dosa semuanya' },
  { id: 'c-harapan-11', surah: 40, from_ayah: 60, to_ayah: 60, theme: 'harapan', title: 'Berdoalah kepada-Ku, niscaya Aku perkenankan' },
  { id: 'c-harapan-12', surah: 66, from_ayah: 8, to_ayah: 8, theme: 'harapan', title: 'Bertaubatlah dengan taubat nasuha' },
  { id: 'c-harapan-13', surah: 93, from_ayah: 3, to_ayah: 5, theme: 'harapan', title: 'Tuhanmu tidak meninggalkanmu dan tidak membencimu' },

  // 4. Syukur & dzikir (13)
  { id: 'c-syukur-01', surah: 2, from_ayah: 152, to_ayah: 152, theme: 'syukur', title: 'Ingatlah Aku, niscaya Aku mengingatmu' },
  { id: 'c-syukur-02', surah: 3, from_ayah: 190, to_ayah: 191, theme: 'syukur', title: 'Mengingat Allah sambil berdiri, duduk, dan berbaring' },
  { id: 'c-syukur-03', surah: 7, from_ayah: 205, to_ayah: 205, theme: 'syukur', title: 'Ingatlah Tuhanmu dalam hati dengan rendah hati' },
  { id: 'c-syukur-04', surah: 13, from_ayah: 28, to_ayah: 28, theme: 'syukur', title: 'Dengan mengingat Allah hati menjadi tenang' },
  { id: 'c-syukur-05', surah: 14, from_ayah: 7, to_ayah: 7, theme: 'syukur', title: 'Jika bersyukur, pasti Aku tambah nikmat' },
  { id: 'c-syukur-06', surah: 16, from_ayah: 18, to_ayah: 18, theme: 'syukur', title: 'Nikmat Allah tak terhitung jumlahnya' },
  { id: 'c-syukur-07', surah: 16, from_ayah: 53, to_ayah: 53, theme: 'syukur', title: 'Segala nikmat yang ada padamu berasal dari Allah' },
  { id: 'c-syukur-08', surah: 27, from_ayah: 40, to_ayah: 40, theme: 'syukur', title: 'Ini termasuk karunia Tuhanku untuk mengujiku' },
  { id: 'c-syukur-09', surah: 31, from_ayah: 12, to_ayah: 12, theme: 'syukur', title: 'Bersyukur adalah untuk kebaikan diri sendiri' },
  { id: 'c-syukur-10', surah: 33, from_ayah: 41, to_ayah: 42, theme: 'syukur', title: 'Berzikirlah sebanyak-banyaknya pagi dan petang' },
  { id: 'c-syukur-11', surah: 55, from_ayah: 13, to_ayah: 13, theme: 'syukur', title: 'Nikmat Tuhanmu yang manakah yang kamu dustakan?' },
  { id: 'c-syukur-12', surah: 76, from_ayah: 25, to_ayah: 26, theme: 'syukur', title: 'Sebutlah nama Tuhanmu pagi, petang, dan malam' },
  { id: 'c-syukur-13', surah: 93, from_ayah: 11, to_ayah: 11, theme: 'syukur', title: 'Terhadap nikmat Tuhanmu, hendaklah engkau nyatakan' },

  // 5. Tawakal (13)
  { id: 'c-tawakal-01', surah: 3, from_ayah: 159, to_ayah: 159, theme: 'tawakal', title: 'Apabila telah bertekad, bertawakallah kepada Allah' },
  { id: 'c-tawakal-02', surah: 3, from_ayah: 160, to_ayah: 160, theme: 'tawakal', title: 'Jika Allah menolongmu, tak ada yang dapat mengalahkanmu' },
  { id: 'c-tawakal-03', surah: 3, from_ayah: 173, to_ayah: 173, theme: 'tawakal', title: 'Cukuplah Allah menjadi penolong kami' },
  { id: 'c-tawakal-04', surah: 8, from_ayah: 2, to_ayah: 2, theme: 'tawakal', title: 'Tanda mukmin: hati bergetar dan bertawakal kepada Allah' },
  { id: 'c-tawakal-05', surah: 9, from_ayah: 51, to_ayah: 51, theme: 'tawakal', title: 'Tidak menimpa kami kecuali yang Allah tetapkan' },
  { id: 'c-tawakal-06', surah: 9, from_ayah: 129, to_ayah: 129, theme: 'tawakal', title: 'Cukuplah Allah bagiku, kepada-Nya aku bertawakal' },
  { id: 'c-tawakal-07', surah: 11, from_ayah: 6, to_ayah: 6, theme: 'tawakal', title: 'Setiap makhluk dijamin rezekinya oleh Allah' },
  { id: 'c-tawakal-08', surah: 11, from_ayah: 56, to_ayah: 56, theme: 'tawakal', title: 'Aku bertawakal kepada Allah, Tuhanku dan Tuhanmu' },
  { id: 'c-tawakal-09', surah: 11, from_ayah: 88, to_ayah: 88, theme: 'tawakal', title: 'Tidak ada taufik bagiku melainkan dengan pertolongan Allah' },
  { id: 'c-tawakal-10', surah: 25, from_ayah: 58, to_ayah: 58, theme: 'tawakal', title: 'Bertawakallah kepada Allah Yang Maha Hidup' },
  { id: 'c-tawakal-11', surah: 33, from_ayah: 3, to_ayah: 3, theme: 'tawakal', title: 'Cukuplah Allah sebagai pemelihara' },
  { id: 'c-tawakal-12', surah: 64, from_ayah: 11, to_ayah: 11, theme: 'tawakal', title: 'Tidak ada musibah kecuali dengan izin Allah' },
  { id: 'c-tawakal-13', surah: 65, from_ayah: 2, to_ayah: 3, theme: 'tawakal', title: 'Jalan keluar & rezeki tak terduga bagi yang bertawakal' },

  // 6. Akhlak & keluarga (13)
  { id: 'c-akhlak-01', surah: 2, from_ayah: 83, to_ayah: 83, theme: 'akhlak', title: 'Berbuat baik kepada orang tua dan bertutur kata baik' },
  { id: 'c-akhlak-02', surah: 2, from_ayah: 263, to_ayah: 263, theme: 'akhlak', title: 'Perkataan baik dan maaf lebih baik dari sedekah menyakitkan' },
  { id: 'c-akhlak-03', surah: 3, from_ayah: 134, to_ayah: 134, theme: 'akhlak', title: 'Menahan amarah dan memaafkan kesalahan manusia' },
  { id: 'c-akhlak-04', surah: 4, from_ayah: 36, to_ayah: 36, theme: 'akhlak', title: 'Berbuat baik kepada orang tua, kerabat, dan tetangga' },
  { id: 'c-akhlak-05', surah: 5, from_ayah: 2, to_ayah: 2, theme: 'akhlak', title: 'Tolong-menolong dalam kebaikan dan ketakwaan' },
  { id: 'c-akhlak-06', surah: 17, from_ayah: 23, to_ayah: 24, theme: 'akhlak', title: 'Berbuat baik & doakan kedua orang tua' },
  { id: 'c-akhlak-07', surah: 17, from_ayah: 53, to_ayah: 53, theme: 'akhlak', title: 'Ucapkanlah perkataan yang lebih baik' },
  { id: 'c-akhlak-08', surah: 25, from_ayah: 63, to_ayah: 63, theme: 'akhlak', title: 'Hamba Ar-Rahman berjalan rendah hati dan berkata damai' },
  { id: 'c-akhlak-09', surah: 30, from_ayah: 21, to_ayah: 21, theme: 'akhlak', title: 'Ketenangan, kasih sayang, dan rahmat dalam keluarga' },
  { id: 'c-akhlak-10', surah: 31, from_ayah: 18, to_ayah: 19, theme: 'akhlak', title: 'Nasihat Luqman tentang kerendahan hati dan tutur kata' },
  { id: 'c-akhlak-11', surah: 41, from_ayah: 34, to_ayah: 34, theme: 'akhlak', title: 'Tolak keburukan dengan cara yang lebih baik' },
  { id: 'c-akhlak-12', surah: 49, from_ayah: 11, to_ayah: 11, theme: 'akhlak', title: 'Jangan saling mengolok dan memberi gelar buruk' },
  { id: 'c-akhlak-13', surah: 49, from_ayah: 12, to_ayah: 12, theme: 'akhlak', title: 'Jauhi prasangka buruk, mencari kesalahan, dan ghibah' },

  // 7. Ibadah & akhirat (13)
  { id: 'c-ibadah-01', surah: 2, from_ayah: 255, to_ayah: 255, theme: 'ibadah', title: 'Ayat Kursi — keagungan Allah' },
  { id: 'c-ibadah-02', surah: 3, from_ayah: 185, to_ayah: 185, theme: 'ibadah', title: 'Setiap yang bernyawa pasti merasakan mati' },
  { id: 'c-ibadah-03', surah: 6, from_ayah: 162, to_ayah: 163, theme: 'ibadah', title: 'Salatku, ibadahku, hidup dan matiku hanya untuk Allah' },
  { id: 'c-ibadah-04', surah: 16, from_ayah: 97, to_ayah: 97, theme: 'ibadah', title: 'Kehidupan yang baik bagi orang beriman dan beramal saleh' },
  { id: 'c-ibadah-05', surah: 17, from_ayah: 78, to_ayah: 79, theme: 'ibadah', title: 'Dirikan salat dan tahajud untuk kedudukan terpuji' },
  { id: 'c-ibadah-06', surah: 28, from_ayah: 77, to_ayah: 77, theme: 'ibadah', title: 'Carilah negeri akhirat tanpa melupakan bagianmu di dunia' },
  { id: 'c-ibadah-07', surah: 29, from_ayah: 45, to_ayah: 45, theme: 'ibadah', title: 'Salat mencegah perbuatan keji dan mungkar' },
  { id: 'c-ibadah-08', surah: 39, from_ayah: 9, to_ayah: 9, theme: 'ibadah', title: 'Keutamaan orang yang beribadah malam dan berilmu' },
  { id: 'c-ibadah-09', surah: 51, from_ayah: 56, to_ayah: 56, theme: 'ibadah', title: 'Tujuan penciptaan jin dan manusia untuk beribadah' },
  { id: 'c-ibadah-10', surah: 59, from_ayah: 18, to_ayah: 18, theme: 'ibadah', title: 'Perhatikan bekal apa yang telah disiapkan untuk hari esok' },
  { id: 'c-ibadah-11', surah: 67, from_ayah: 2, to_ayah: 2, theme: 'ibadah', title: 'Hidup dan mati untuk menguji siapa yang terbaik amalnya' },
  { id: 'c-ibadah-12', surah: 87, from_ayah: 16, to_ayah: 17, theme: 'ibadah', title: 'Kehidupan akhirat lebih baik dan lebih kekal' },
  { id: 'c-ibadah-13', surah: 99, from_ayah: 7, to_ayah: 8, theme: 'ibadah', title: 'Balasan sekecil zarrah kebaikan & keburukan' },
]

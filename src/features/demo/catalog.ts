// The demo businesses: what each sells and buys, who it deals with, and what it spends every month. Pure data, read
// by `seed.ts`. Every name is made up; emails use example.com.

export type BusinessKey = 'dagang' | 'jasa' | 'manufaktur'

/** An item of the catalog. Prices in rupiah; `order` is the usual quantity of one invoice line, in units. */
export type CatalogItem = {
  code: string
  name: string
  category: string
  unit: string
  kind: 'inventory' | 'service'
  /** Selling price; absent for what is only bought (raw materials). */
  sell?: number
  /** Buying price (inventory) or what the work costs to buy in (services bought from freelancers). */
  cost?: number
  /** Index into the business's vendors: who supplies it. */
  vendor?: number
  /** Restock when the units on hand drop below this. */
  reorder?: number
  order?: [number, number]
  /** How often it sells, relative to the other items. */
  demand?: number
  /** Raw materials sit on their own inventory account (manufacturing). */
  raw?: boolean
  /** What one unit is made of (manufacturing): `[material code, units per unit]`. */
  bom?: [string, number][]
  /** Sold every month to the retainer clients (services). */
  retainer?: boolean
}

/** A fixed monthly cost. `day` is the day of the month; `account` an account code (skipped when the template lacks it). */
export type MonthlyCost = { day: number; account: string; description: string; amount: [number, number]; from: 'bank' | 'cash'; vendor?: number; every?: number }

export type Business = {
  key: BusinessKey
  name: string
  address: string
  phone: string
  email: string
  npwp: string
  bank: string
  footer: string
  units: string[]
  categories: string[]
  items: CatalogItem[]
  /** Business customers: `[prefix, names]` pairs combined into display names. */
  customerKinds: [string, string[]][]
  customerCount: number
  vendors: { name: string; person: string; city: string; terms: number; taxed: boolean }[]
  costs: MonthlyCost[]
  /** Invoices per working day at the start of the period (the volume grows over it). */
  invoicesPerDay: number
  /** Cash sales over the counter, one receipt a day (trading only). */
  counterSales: boolean
  estimatesPerMonth: number
  opening: { cash: number; bank: number; equipment: number; depreciation: number; monthlyDepreciation: number; machines?: number; machineDepreciation?: number }
  salaries: number
}

export const FIRST_NAMES = ['Budi', 'Siti', 'Agus', 'Rina', 'Hendra', 'Wulan', 'Andi', 'Yuni', 'Rizky', 'Dian', 'Fajar', 'Indah', 'Eko', 'Lestari', 'Bayu', 'Nur', 'Teguh', 'Ayu', 'Joko', 'Ratna', 'Dimas', 'Sari', 'Arif', 'Maya', 'Gilang', 'Putri', 'Yoga', 'Fitri', 'Rudi', 'Anisa']
export const LAST_NAMES = ['Santoso', 'Wijaya', 'Pratama', 'Saputra', 'Hidayat', 'Kurniawan', 'Setiawan', 'Rahmawati', 'Nugroho', 'Susanto', 'Wibowo', 'Halim', 'Siregar', 'Nasution', 'Lubis', 'Simanjuntak', 'Gunawan', 'Permana', 'Hakim', 'Utami']
export const CITIES = ['Jakarta Selatan', 'Jakarta Barat', 'Jakarta Timur', 'Bandung', 'Bekasi', 'Tangerang Selatan', 'Depok', 'Bogor', 'Surabaya', 'Yogyakarta', 'Semarang', 'Malang']
export const STREETS = ['Jl. Melati', 'Jl. Kenanga', 'Jl. Cempaka Putih', 'Jl. Raya Pasar Minggu', 'Jl. Gatot Subroto', 'Jl. Merdeka', 'Jl. Diponegoro', 'Jl. Ahmad Yani', 'Jl. Sudirman', 'Jl. Pemuda', 'Jl. Veteran', 'Jl. Pahlawan', 'Jl. Anggrek', 'Jl. Flamboyan']

const dagang: Business = {
  key: 'dagang',
  name: 'CV Sumber Rasa Nusantara',
  address: 'Jl. Raya Pasar Minggu No. 118\nJakarta Selatan 12510',
  phone: '021-7890-1234',
  email: 'halo@sumberrasa.example.com',
  npwp: '0123456789012345',
  bank: 'Bank contoh 123-456-7890 a.n. CV Sumber Rasa Nusantara',
  footer: 'Terima kasih atas kepercayaan Anda. Barang yang sudah dibeli dapat ditukar dalam 7 hari dengan nota.',
  units: ['pcs', 'kg', 'pak', 'karton', 'botol', 'liter'],
  categories: ['Kopi', 'Teh', 'Susu & Krimer', 'Gula & Pemanis', 'Sirup', 'Kemasan', 'Peralatan'],
  items: [
    { code: 'KP-001', name: 'Kopi Arabika Gayo Biji 1 kg', category: 'Kopi', unit: 'kg', kind: 'inventory', sell: 304_500, cost: 210_000, vendor: 0, reorder: 40, order: [3, 15], demand: 9 },
    { code: 'KP-002', name: 'Kopi Robusta Lampung Biji 1 kg', category: 'Kopi', unit: 'kg', kind: 'inventory', sell: 171_000, cost: 118_000, vendor: 0, reorder: 60, order: [4, 22], demand: 10 },
    { code: 'KP-003', name: 'Kopi Arabika Toraja Biji 1 kg', category: 'Kopi', unit: 'kg', kind: 'inventory', sell: 336_500, cost: 232_000, vendor: 0, reorder: 20, order: [2, 9], demand: 5 },
    { code: 'KP-004', name: 'Kopi Blend Espresso House 1 kg', category: 'Kopi', unit: 'kg', kind: 'inventory', sell: 232_000, cost: 160_000, vendor: 0, reorder: 50, order: [4, 18], demand: 9 },
    { code: 'KP-005', name: 'Kopi Bubuk Tubruk 250 g', category: 'Kopi', unit: 'pak', kind: 'inventory', sell: 35_500, cost: 24_500, vendor: 0, reorder: 80, order: [8, 45], demand: 6 },
    { code: 'TH-001', name: 'Teh Hijau Melati 250 g', category: 'Teh', unit: 'pak', kind: 'inventory', sell: 40_500, cost: 28_000, vendor: 1, reorder: 50, order: [4, 30], demand: 5 },
    { code: 'TH-002', name: 'Teh Hitam Celup isi 100', category: 'Teh', unit: 'pak', kind: 'inventory', sell: 54_500, cost: 37_500, vendor: 1, reorder: 40, order: [3, 18], demand: 5 },
    { code: 'TH-003', name: 'Teh Tarik Bubuk 1 kg', category: 'Teh', unit: 'pak', kind: 'inventory', sell: 100_000, cost: 69_000, vendor: 1, reorder: 25, order: [3, 12], demand: 3 },
    { code: 'TH-004', name: 'Matcha Bubuk Premium 500 g', category: 'Teh', unit: 'pak', kind: 'inventory', sell: 275_500, cost: 190_000, vendor: 1, reorder: 15, order: [2, 8], demand: 3 },
    { code: 'SU-001', name: 'Susu UHT Full Cream 1 L (karton isi 12)', category: 'Susu & Krimer', unit: 'karton', kind: 'inventory', sell: 274_000, cost: 189_000, vendor: 2, reorder: 60, order: [4, 22], demand: 10 },
    { code: 'SU-002', name: 'Susu Kental Manis 490 g (karton isi 48)', category: 'Susu & Krimer', unit: 'karton', kind: 'inventory', sell: 678_500, cost: 468_000, vendor: 2, reorder: 20, order: [2, 6], demand: 4 },
    { code: 'SU-003', name: 'Krimer Bubuk Nabati 1 kg', category: 'Susu & Krimer', unit: 'pak', kind: 'inventory', sell: 64_000, cost: 44_000, vendor: 2, reorder: 40, order: [3, 18], demand: 5 },
    { code: 'SU-004', name: 'Susu Oat Barista 1 L (karton isi 6)', category: 'Susu & Krimer', unit: 'karton', kind: 'inventory', sell: 365_500, cost: 252_000, vendor: 2, reorder: 25, order: [2, 9], demand: 4 },
    { code: 'GL-001', name: 'Gula Pasir Kristal 1 kg', category: 'Gula & Pemanis', unit: 'kg', kind: 'inventory', sell: 22_000, cost: 15_200, vendor: 3, reorder: 200, order: [15, 75], demand: 7 },
    { code: 'GL-002', name: 'Gula Aren Cair 1 L', category: 'Gula & Pemanis', unit: 'botol', kind: 'inventory', sell: 66_500, cost: 46_000, vendor: 3, reorder: 50, order: [4, 30], demand: 7 },
    { code: 'GL-003', name: 'Gula Cair Fruktosa 1 L', category: 'Gula & Pemanis', unit: 'botol', kind: 'inventory', sell: 32_500, cost: 22_500, vendor: 3, reorder: 50, order: [4, 22], demand: 5 },
    { code: 'SR-001', name: 'Sirup Rasa Vanila 750 ml', category: 'Sirup', unit: 'botol', kind: 'inventory', sell: 122_000, cost: 84_000, vendor: 4, reorder: 25, order: [2, 9], demand: 4 },
    { code: 'SR-002', name: 'Sirup Rasa Karamel 750 ml', category: 'Sirup', unit: 'botol', kind: 'inventory', sell: 122_000, cost: 84_000, vendor: 4, reorder: 25, order: [2, 9], demand: 4 },
    { code: 'SR-003', name: 'Sirup Rasa Hazelnut 750 ml', category: 'Sirup', unit: 'botol', kind: 'inventory', sell: 122_000, cost: 84_000, vendor: 4, reorder: 20, order: [2, 8], demand: 3 },
    { code: 'SR-004', name: 'Saus Cokelat 2 kg', category: 'Sirup', unit: 'botol', kind: 'inventory', sell: 149_500, cost: 103_000, vendor: 4, reorder: 15, order: [2, 6], demand: 3 },
    { code: 'KM-001', name: 'Gelas Plastik 16 oz (pak isi 50)', category: 'Kemasan', unit: 'pak', kind: 'inventory', sell: 35_000, cost: 24_000, vendor: 5, reorder: 150, order: [15, 60], demand: 8 },
    { code: 'KM-002', name: 'Tutup Gelas Datar (pak isi 50)', category: 'Kemasan', unit: 'pak', kind: 'inventory', sell: 13_000, cost: 8_800, vendor: 5, reorder: 150, order: [15, 60], demand: 7 },
    { code: 'KM-003', name: 'Gelas Kertas 8 oz (pak isi 50)', category: 'Kemasan', unit: 'pak', kind: 'inventory', sell: 42_000, cost: 29_000, vendor: 5, reorder: 80, order: [8, 30], demand: 5 },
    { code: 'KM-004', name: 'Sedotan Kertas (pak isi 100)', category: 'Kemasan', unit: 'pak', kind: 'inventory', sell: 26_000, cost: 18_000, vendor: 5, reorder: 80, order: [8, 30], demand: 5 },
    { code: 'KM-005', name: 'Kantong Kertas Bawa Pulang (pak isi 100)', category: 'Kemasan', unit: 'pak', kind: 'inventory', sell: 64_000, cost: 44_000, vendor: 5, reorder: 40, order: [3, 15], demand: 4 },
    { code: 'PR-001', name: 'Filter Kertas V60 (isi 100)', category: 'Peralatan', unit: 'pak', kind: 'inventory', sell: 75_500, cost: 52_000, vendor: 6, reorder: 30, order: [3, 15], demand: 3 },
    { code: 'PR-002', name: 'Milk Jug Stainless 600 ml', category: 'Peralatan', unit: 'pcs', kind: 'inventory', sell: 142_000, cost: 98_000, vendor: 6, reorder: 8, order: [2, 4], demand: 1 },
    { code: 'PR-003', name: 'Timbangan Digital Kopi', category: 'Peralatan', unit: 'pcs', kind: 'inventory', sell: 239_000, cost: 165_000, vendor: 6, reorder: 6, order: [2, 3], demand: 1 },
    { code: 'PR-004', name: 'Tamper Espresso 58 mm', category: 'Peralatan', unit: 'pcs', kind: 'inventory', sell: 284_000, cost: 196_000, vendor: 6, reorder: 5, order: [2, 3], demand: 1 },
    { code: 'JS-001', name: 'Ongkos kirim', category: 'Peralatan', unit: 'pcs', kind: 'service', sell: 35_000, demand: 0 },
  ],
  customerKinds: [
    ['Kedai Kopi', ['Senja Pagi', 'Sudut Kota', 'Teras Kita', 'Langkah Kecil', 'Rumah Seduh', 'Pojok Rasa', 'Kopi Tetangga', 'Satu Cangkir']],
    ['Kafe', ['Ruang Temu', 'Halaman Belakang', 'Taman Bacaan', 'Lantai Dua', 'Simpang Lima', 'Arunika']],
    ['PT', ['Hotel Taman Sari Indah', 'Boga Rasa Mandiri', 'Kantin Sehat Sejahtera', 'Restoran Nusa Selera', 'Katering Prima Hidangan']],
    ['CV', ['Roastery Bukit Hijau', 'Toko Kue Manis Legit', 'Minuman Segar Abadi', 'Warung Makan Ibu Ratna']],
  ],
  customerCount: 23,
  vendors: [
    { name: 'CV Kebun Kopi Dataran Tinggi', person: 'Teguh Hidayat', city: 'Bandung', terms: 30, taxed: true },
    { name: 'PT Teh Lereng Gunung', person: 'Ratna Wibowo', city: 'Bogor', terms: 30, taxed: true },
    { name: 'PT Distribusi Susu Segar', person: 'Andi Saputra', city: 'Bekasi', terms: 14, taxed: true },
    { name: 'UD Gula Aren Sejahtera', person: 'Joko Susanto', city: 'Tangerang Selatan', terms: 7, taxed: false },
    { name: 'CV Aneka Sirup Wangi', person: 'Maya Halim', city: 'Jakarta Barat', terms: 30, taxed: true },
    { name: 'PT Kemasan Plastik Mandiri', person: 'Rudi Gunawan', city: 'Jakarta Timur', terms: 30, taxed: true },
    { name: 'CV Perkakas Barista', person: 'Gilang Permana', city: 'Surabaya', terms: 14, taxed: true },
    { name: 'Bapak Hendra Wijaya', person: 'Hendra Wijaya', city: 'Jakarta Selatan', terms: 0, taxed: false },
  ],
  costs: [
    { day: 1, account: '6-10100', description: 'Sewa ruko dan gudang', amount: [9_500_000, 9_500_000], from: 'bank', vendor: 7 },
    { day: 10, account: '6-10200', description: 'Listrik dan air', amount: [2_800_000, 4_200_000], from: 'bank' },
    { day: 12, account: '6-10300', description: 'Internet kantor dan pulsa', amount: [850_000, 950_000], from: 'bank' },
    { day: 18, account: '6-10500', description: 'Perlengkapan kantor dan gudang', amount: [400_000, 1_300_000], from: 'cash' },
    { day: 22, account: '6-10600', description: 'Iklan media sosial', amount: [2_000_000, 4_500_000], from: 'bank', every: 2 },
  ],
  invoicesPerDay: 2.4,
  counterSales: true,
  estimatesPerMonth: 4,
  opening: { cash: 12_500_000, bank: 285_000_000, equipment: 145_000_000, depreciation: 36_000_000, monthlyDepreciation: 2_400_000 },
  salaries: 27_500_000,
}

const jasa: Business = {
  key: 'jasa',
  name: 'PT Solusi Digital Kreasi',
  address: 'Jl. Gatot Subroto Kav. 52, Lantai 7\nJakarta Selatan 12950',
  phone: '021-5250-7788',
  email: 'finance@solusidigital.example.com',
  npwp: '0234567890123456',
  bank: 'Bank contoh 987-654-3210 a.n. PT Solusi Digital Kreasi',
  footer: 'Pembayaran melalui transfer bank. Mohon cantumkan nomor faktur pada berita transfer.',
  units: ['jam', 'paket', 'bulan', 'halaman', 'tahun'],
  categories: ['Pengembangan', 'Pemeliharaan', 'Pemasaran Digital', 'Desain', 'Konsultasi', 'Infrastruktur'],
  items: [
    { code: 'DEV-01', name: 'Pembuatan Website Company Profile', category: 'Pengembangan', unit: 'paket', kind: 'service', sell: 18_500_000, cost: 7_000_000, vendor: 0, order: [1, 1], demand: 4 },
    { code: 'DEV-02', name: 'Pembuatan Toko Online', category: 'Pengembangan', unit: 'paket', kind: 'service', sell: 42_000_000, cost: 16_000_000, vendor: 0, order: [1, 1], demand: 1 },
    { code: 'DEV-03', name: 'Pengembangan Aplikasi (per jam)', category: 'Pengembangan', unit: 'jam', kind: 'service', sell: 450_000, cost: 220_000, vendor: 1, order: [8, 40], demand: 5 },
    { code: 'DEV-04', name: 'Integrasi Sistem Pembayaran', category: 'Pengembangan', unit: 'paket', kind: 'service', sell: 12_000_000, cost: 4_500_000, vendor: 1, order: [1, 1], demand: 2 },
    { code: 'MNT-01', name: 'Pemeliharaan Website Bulanan', category: 'Pemeliharaan', unit: 'bulan', kind: 'service', sell: 2_500_000, order: [1, 1], demand: 0, retainer: true },
    { code: 'MNT-02', name: 'Dukungan Teknis Prioritas', category: 'Pemeliharaan', unit: 'bulan', kind: 'service', sell: 6_000_000, order: [1, 1], demand: 0, retainer: true },
    { code: 'MKT-01', name: 'Pengelolaan Media Sosial', category: 'Pemasaran Digital', unit: 'bulan', kind: 'service', sell: 7_500_000, cost: 3_000_000, vendor: 2, order: [1, 1], demand: 0, retainer: true },
    { code: 'MKT-02', name: 'Optimasi Mesin Pencari (SEO)', category: 'Pemasaran Digital', unit: 'bulan', kind: 'service', sell: 5_500_000, order: [1, 1], demand: 0, retainer: true },
    { code: 'MKT-03', name: 'Kampanye Iklan Digital', category: 'Pemasaran Digital', unit: 'paket', kind: 'service', sell: 9_000_000, cost: 2_500_000, vendor: 2, order: [1, 1], demand: 3 },
    { code: 'DSN-01', name: 'Desain Logo dan Identitas Visual', category: 'Desain', unit: 'paket', kind: 'service', sell: 8_500_000, cost: 3_500_000, vendor: 3, order: [1, 1], demand: 3 },
    { code: 'DSN-02', name: 'Desain Antarmuka Aplikasi', category: 'Desain', unit: 'halaman', kind: 'service', sell: 1_200_000, cost: 500_000, vendor: 3, order: [3, 10], demand: 3 },
    { code: 'KNS-01', name: 'Konsultasi Transformasi Digital', category: 'Konsultasi', unit: 'jam', kind: 'service', sell: 1_500_000, order: [2, 8], demand: 3 },
    { code: 'KNS-02', name: 'Pelatihan Tim (per sesi)', category: 'Konsultasi', unit: 'paket', kind: 'service', sell: 6_500_000, order: [1, 3], demand: 2 },
    { code: 'INF-01', name: 'Hosting dan Domain Tahunan', category: 'Infrastruktur', unit: 'tahun', kind: 'service', sell: 3_600_000, cost: 1_800_000, vendor: 4, order: [1, 1], demand: 3 },
    { code: 'INF-02', name: 'Sertifikat Keamanan SSL', category: 'Infrastruktur', unit: 'tahun', kind: 'service', sell: 1_250_000, cost: 650_000, vendor: 4, order: [1, 1], demand: 2 },
  ],
  customerKinds: [
    ['PT', ['Maju Bersama Logistik', 'Cahaya Properti Indonesia', 'Sinar Medika Utama', 'Edukasi Cerdas Nusantara', 'Agro Lestari Makmur', 'Kreatif Busana Indah', 'Bangun Karya Konstruksi', 'Finansial Mitra Sejahtera', 'Wisata Pesona Alam', 'Retail Serba Ada']],
    ['CV', ['Mebel Jati Lestari', 'Percetakan Warna Prima', 'Bengkel Motor Jaya', 'Toko Bangunan Kokoh']],
    ['Klinik', ['Gigi Senyum Sehat', 'Kecantikan Aura', 'Pratama Keluarga Bahagia']],
    ['Yayasan', ['Pendidikan Tunas Bangsa', 'Peduli Lingkungan Hijau']],
  ],
  customerCount: 22,
  vendors: [
    { name: 'Studio Kode Freelance', person: 'Fajar Nugroho', city: 'Yogyakarta', terms: 14, taxed: false },
    { name: 'CV Tim Pengembang Lepas', person: 'Dimas Kurniawan', city: 'Malang', terms: 14, taxed: true },
    { name: 'Agensi Konten Kreatif', person: 'Putri Utami', city: 'Bandung', terms: 14, taxed: false },
    { name: 'Desainer Lepas Arif Hakim', person: 'Arif Hakim', city: 'Depok', terms: 7, taxed: false },
    { name: 'PT Awan Data Server', person: 'Rizky Siregar', city: 'Jakarta Barat', terms: 30, taxed: true },
    { name: 'PT Ruang Kerja Bersama', person: 'Indah Lubis', city: 'Jakarta Selatan', terms: 0, taxed: true },
  ],
  costs: [
    { day: 1, account: '6-10100', description: 'Sewa ruang kantor', amount: [22_000_000, 22_000_000], from: 'bank', vendor: 5 },
    { day: 8, account: '6-10300', description: 'Internet dan langganan perangkat lunak', amount: [4_200_000, 5_100_000], from: 'bank' },
    { day: 10, account: '6-10200', description: 'Listrik kantor', amount: [1_800_000, 2_600_000], from: 'bank' },
    { day: 16, account: '6-10500', description: 'Perlengkapan kantor', amount: [350_000, 900_000], from: 'cash' },
    { day: 20, account: '6-10600', description: 'Iklan dan acara komunitas', amount: [3_000_000, 7_500_000], from: 'bank', every: 2 },
  ],
  invoicesPerDay: 0.3,
  counterSales: false,
  estimatesPerMonth: 8,
  opening: { cash: 6_000_000, bank: 420_000_000, equipment: 210_000_000, depreciation: 52_500_000, monthlyDepreciation: 4_375_000 },
  salaries: 96_000_000,
}

const manufaktur: Business = {
  key: 'manufaktur',
  name: 'CV Konveksi Benang Emas',
  address: 'Jl. Raya Cibaduyut No. 77\nBandung 40236',
  phone: '022-540-6677',
  email: 'order@benangemas.example.com',
  npwp: '0345678901234567',
  bank: 'Bank contoh 555-010-2020 a.n. CV Konveksi Benang Emas',
  footer: 'Pesanan seragam diproses 14 hari kerja setelah uang muka diterima.',
  units: ['pcs', 'kg', 'meter', 'cone', 'gross', 'lusin', 'rol'],
  categories: ['Kain', 'Aksesori Jahit', 'Kemasan', 'Kaos', 'Kemeja', 'Jaket', 'Tas'],
  items: [
    { code: 'BB-001', name: 'Kain Katun Combed 30s', category: 'Kain', unit: 'kg', kind: 'inventory', cost: 118_000, vendor: 0, reorder: 300, raw: true },
    { code: 'BB-002', name: 'Kain Drill Seragam', category: 'Kain', unit: 'meter', kind: 'inventory', cost: 42_000, vendor: 0, reorder: 600, raw: true },
    { code: 'BB-003', name: 'Kain Lacoste Pique', category: 'Kain', unit: 'kg', kind: 'inventory', cost: 135_000, vendor: 0, reorder: 150, raw: true },
    { code: 'BB-004', name: 'Kain Parasut Taslan', category: 'Kain', unit: 'meter', kind: 'inventory', cost: 28_000, vendor: 1, reorder: 400, raw: true },
    { code: 'BB-005', name: 'Kain Kanvas 12 oz', category: 'Kain', unit: 'meter', kind: 'inventory', cost: 36_000, vendor: 1, reorder: 300, raw: true },
    { code: 'BP-001', name: 'Benang Jahit Polyester', category: 'Aksesori Jahit', unit: 'cone', kind: 'inventory', cost: 18_500, vendor: 2, reorder: 120, raw: true },
    { code: 'BP-002', name: 'Kancing Kemeja', category: 'Aksesori Jahit', unit: 'gross', kind: 'inventory', cost: 22_000, vendor: 2, reorder: 60, raw: true },
    { code: 'BP-003', name: 'Resleting Jaket 60 cm', category: 'Aksesori Jahit', unit: 'pcs', kind: 'inventory', cost: 6_500, vendor: 2, reorder: 400, raw: true },
    { code: 'BP-004', name: 'Label Tenun Merek', category: 'Aksesori Jahit', unit: 'pcs', kind: 'inventory', cost: 900, vendor: 2, reorder: 3000, raw: true },
    { code: 'BP-005', name: 'Plastik Kemasan OPP', category: 'Kemasan', unit: 'pcs', kind: 'inventory', cost: 450, vendor: 3, reorder: 3000, raw: true },
    { code: 'BJ-001', name: 'Kaos Polos Katun 30s', category: 'Kaos', unit: 'pcs', kind: 'inventory', sell: 52_000, reorder: 400, order: [24, 240], demand: 9, bom: [['BB-001', 0.24], ['BP-001', 0.02], ['BP-004', 1], ['BP-005', 1]] },
    { code: 'BJ-002', name: 'Kaos Sablon Acara', category: 'Kaos', unit: 'pcs', kind: 'inventory', sell: 68_000, reorder: 200, order: [36, 300], demand: 6, bom: [['BB-001', 0.25], ['BP-001', 0.02], ['BP-004', 1], ['BP-005', 1]] },
    { code: 'BJ-003', name: 'Polo Shirt Lacoste', category: 'Kaos', unit: 'pcs', kind: 'inventory', sell: 95_000, reorder: 150, order: [24, 120], demand: 5, bom: [['BB-003', 0.3], ['BP-001', 0.03], ['BP-002', 0.025], ['BP-004', 1], ['BP-005', 1]] },
    { code: 'BJ-004', name: 'Kemeja Seragam Kerja', category: 'Kemeja', unit: 'pcs', kind: 'inventory', sell: 145_000, reorder: 120, order: [12, 100], demand: 6, bom: [['BB-002', 1.6], ['BP-001', 0.04], ['BP-002', 0.06], ['BP-004', 1], ['BP-005', 1]] },
    { code: 'BJ-005', name: 'Jaket Parasut Komunitas', category: 'Jaket', unit: 'pcs', kind: 'inventory', sell: 185_000, reorder: 80, order: [12, 60], demand: 3, bom: [['BB-004', 1.8], ['BP-001', 0.05], ['BP-003', 1], ['BP-004', 1], ['BP-005', 1]] },
    { code: 'BJ-006', name: 'Totebag Kanvas Sablon', category: 'Tas', unit: 'pcs', kind: 'inventory', sell: 42_000, reorder: 200, order: [50, 300], demand: 4, bom: [['BB-005', 0.5], ['BP-001', 0.01], ['BP-004', 1], ['BP-005', 1]] },
    { code: 'JS-001', name: 'Jasa Sablon Tambahan per Titik', category: 'Kaos', unit: 'pcs', kind: 'service', sell: 8_000, order: [24, 240], demand: 2 },
  ],
  customerKinds: [
    ['PT', ['Maju Bersama Logistik', 'Bangun Karya Konstruksi', 'Agro Lestari Makmur', 'Energi Surya Terang', 'Transportasi Cepat Andal']],
    ['Sekolah', ['Tunas Harapan', 'Cendekia Mulia', 'Bina Insani']],
    ['Komunitas', ['Pesepeda Kota Kembang', 'Pelari Pagi Bandung', 'Pecinta Alam Rimba']],
    ['Toko', ['Busana Ceria', 'Grosir Pakaian Sentosa', 'Distro Anak Muda', 'Seragam Kita']],
  ],
  customerCount: 18,
  vendors: [
    { name: 'PT Tekstil Jaya Abadi', person: 'Bayu Setiawan', city: 'Bandung', terms: 30, taxed: true },
    { name: 'CV Kain Parasut Sentosa', person: 'Yuni Nasution', city: 'Bandung', terms: 30, taxed: true },
    { name: 'Toko Aksesori Jahit Lengkap', person: 'Eko Pratama', city: 'Bandung', terms: 7, taxed: false },
    { name: 'CV Plastik Kemas Bening', person: 'Sari Simanjuntak', city: 'Bekasi', terms: 14, taxed: true },
    { name: 'Ibu Wulan Hakim', person: 'Wulan Hakim', city: 'Bandung', terms: 0, taxed: false },
  ],
  costs: [
    { day: 1, account: '6-10100', description: 'Sewa bangunan workshop', amount: [18_000_000, 18_000_000], from: 'bank', vendor: 4 },
    { day: 10, account: '5-20200', description: 'Listrik produksi', amount: [7_500_000, 11_000_000], from: 'bank' },
    { day: 10, account: '6-10200', description: 'Listrik dan air kantor', amount: [900_000, 1_400_000], from: 'bank' },
    { day: 12, account: '6-10300', description: 'Internet dan telepon', amount: [650_000, 750_000], from: 'bank' },
    { day: 15, account: '5-20400', description: 'Servis mesin jahit', amount: [1_200_000, 3_500_000], from: 'cash', every: 2 },
    { day: 25, account: '5-20100', description: 'Upah penjahit', amount: [52_000_000, 60_000_000], from: 'bank' },
  ],
  invoicesPerDay: 0.45,
  counterSales: false,
  estimatesPerMonth: 6,
  opening: { cash: 8_000_000, bank: 310_000_000, equipment: 35_000_000, depreciation: 10_500_000, monthlyDepreciation: 580_000, machines: 260_000_000, machineDepreciation: 4_300_000 },
  salaries: 24_000_000,
}

export const BUSINESSES: Record<BusinessKey, Business> = { dagang, jasa, manufaktur }

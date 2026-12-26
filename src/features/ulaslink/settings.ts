import { defineSettings, type ValuesOf } from '@/features/settings/define'
import { httpUrl } from './contract'

const shopAddress = (value: string) =>
  !value || httpUrl(value) ? null : 'Alamat harus dimulai dengan https://. Buka toko Anda di browser, lalu salin alamatnya dari atas layar.'

const declaration = defineSettings({
  sections: [
    {
      id: 'card-shop',
      title: 'Penjualan kartu',
      description: 'Isi hanya jika Anda menjual kartu. Setelah satu alamat toko diisi, halaman depan menawarkan kartu Anda dan halaman Pesan Kartu terbuka untuk pengunjung. Jika kedua alamat kosong, keduanya tidak tampil.',
      order: 40,
    },
    {
      id: 'integrations',
      title: 'Integrasi',
      description: 'Konfigurasi layanan pihak ketiga seperti Google Maps.',
      order: 50,
    },
  ],
  settings: {
    // Public: the front page, the FAQ, and /pesan show exactly these values.
    'ulaslink.tokopediaUrl': {
      section: 'card-shop',
      type: 'text',
      label: 'Alamat toko di Tokopedia',
      description: 'Contoh: https://www.tokopedia.com/nama-toko. Tombol "Beli di Tokopedia" membuka alamat ini. Kosongkan jika Anda tidak berjualan di sana.',
      default: '',
      maxLength: 500,
      validate: shopAddress,
      public: true,
    },
    'ulaslink.shopeeUrl': {
      section: 'card-shop',
      type: 'text',
      label: 'Alamat toko di Shopee',
      description: 'Contoh: https://shopee.co.id/nama-toko. Tombol "Beli di Shopee" membuka alamat ini. Kosongkan jika Anda tidak berjualan di sana.',
      default: '',
      maxLength: 500,
      validate: shopAddress,
      public: true,
    },
    'ulaslink.cardPrice': {
      section: 'card-shop',
      type: 'text',
      label: 'Harga satu kartu',
      description: 'Contoh: Rp49.000. Tampil di halaman Pesan Kartu. Kosongkan jika tidak ingin menampilkan harga.',
      default: '',
      maxLength: 40,
      public: true,
    },
    'ulaslink.googleMapsApiKey': {
      section: 'integrations',
      type: 'text',
      label: 'Google Maps API Key',
      description: 'API Key untuk fitur pencarian lokasi bisnis otomatis (Places Autocomplete). Dibiarkan kosong jika ingin input manual.',
      default: '',
      public: true,
      env: 'GOOGLE_MAPS_API_KEY',
    },
  },
})

export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

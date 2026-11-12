import { defineSettings, type ValuesOf } from '@/features/settings/define'

const declaration = defineSettings({
  sections: [
    {
      id: 'integrations',
      title: 'Integrasi',
      description: 'Konfigurasi layanan pihak ketiga seperti Google Maps.',
      order: 50,
    },
  ],
  settings: {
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

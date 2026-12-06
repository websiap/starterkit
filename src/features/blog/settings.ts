// The blog's settings (docs/blog/SPEC.md §4). Every value is public: the public pages read them. The site's name and
// logo stay with the starter (`site.title`, the brand plugin).
import { defineSettings, type ValuesOf } from '@/features/settings/define'

const url = (value: string): string | null => (!value || /^https:\/\/[^\s/]+\.[^\s]+$/i.test(value) ? null : 'Isi alamat lengkap yang diawali https://.')
const email = (value: string): string | null => (!value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? null : 'Isi alamat email yang valid.')

const social = (label: string, description: string, validate = url) => ({
  section: 'blog-author', type: 'text', label, description, default: '', maxLength: 200, public: true, validate,
}) as const

const declaration = defineSettings({
  sections: [
    { id: 'blog', title: 'Blog', description: 'Tampilan dan isi halaman publik blog.', order: 10 },
    { id: 'blog-author', title: 'Penulis dan media sosial', description: 'Kotak penulis di bawah artikel dan tautan di footer. Kosongkan nama penulis untuk menyembunyikan kotaknya.', order: 11 },
  ],
  settings: {
    'blog.tagline': { section: 'blog', type: 'text', label: 'Slogan', description: 'Tampil di bawah nama situs.', default: '', maxLength: 160, public: true },
    'blog.layout': {
      section: 'blog', type: 'select', label: 'Tata letak', default: 'minimal', public: true,
      options: [
        { value: 'minimal', label: 'Minimal: satu kolom, daftar teks' },
        { value: 'majalah', label: 'Majalah: kartu bergambar sampul' },
        { value: 'sidebar', label: 'Sidebar: daftar dengan kolom samping' },
      ],
    },
    'blog.accent': {
      section: 'blog', type: 'select', label: 'Warna aksen', default: 'biru', public: true,
      options: [
        { value: 'biru', label: 'Biru' }, { value: 'hijau', label: 'Hijau' }, { value: 'ungu', label: 'Ungu' },
        { value: 'merah', label: 'Merah' }, { value: 'oranye', label: 'Oranye' }, { value: 'abu', label: 'Abu-abu' },
      ],
    },
    'blog.font': {
      section: 'blog', type: 'select', label: 'Huruf', default: 'sans', public: true,
      options: [{ value: 'sans', label: 'Sans-serif' }, { value: 'serif', label: 'Serif' }, { value: 'mono', label: 'Monospace' }],
    },
    'blog.colorScheme': {
      section: 'blog', type: 'select', label: 'Skema warna', default: 'auto', public: true,
      options: [{ value: 'auto', label: 'Ikuti perangkat' }, { value: 'terang', label: 'Terang' }, { value: 'gelap', label: 'Gelap' }],
    },
    'blog.timeZone': {
      section: 'blog', type: 'select', label: 'Zona waktu', description: 'Untuk tanggal artikel, arsip, dan jadwal terbit.', default: 'Asia/Jakarta', public: true,
      options: [{ value: 'Asia/Jakarta', label: 'WIB (Asia/Jakarta)' }, { value: 'Asia/Makassar', label: 'WITA (Asia/Makassar)' }, { value: 'Asia/Jayapura', label: 'WIT (Asia/Jayapura)' }],
    },
    'blog.postsPerPage': { section: 'blog', type: 'number', label: 'Artikel per halaman', default: 10, min: 5, max: 30, integer: true, public: true },
    'blog.showReadingTime': { section: 'blog', type: 'boolean', label: 'Tampilkan waktu baca', default: true, public: true },
    'blog.authorName': { section: 'blog-author', type: 'text', label: 'Nama penulis', default: '', maxLength: 80, public: true },
    'blog.authorBio': { section: 'blog-author', type: 'textarea', label: 'Bio penulis', default: '', maxLength: 300, public: true },
    'blog.socialEmail': social('Email', 'Alamat email untuk dihubungi.', email),
    'blog.socialInstagram': social('Instagram', 'Alamat profil, mis. https://instagram.com/nama.'),
    'blog.socialX': social('X (Twitter)', 'Alamat profil, mis. https://x.com/nama.'),
    'blog.socialFacebook': social('Facebook', 'Alamat halaman atau profil.'),
    'blog.socialYoutube': social('YouTube', 'Alamat kanal.'),
    'blog.socialGithub': social('GitHub', 'Alamat profil.'),
    'blog.socialLinkedin': social('LinkedIn', 'Alamat profil.'),
  },
})
export default declaration

declare module '@/features/settings/define' {
  interface SettingValues extends ValuesOf<typeof declaration> {}
}

// Fills a throwaway copy of the app with four invented courses, for the screenshots of lms.md:
//   bun docs/installer/content/lms/contoh-isi.mjs http://localhost:5184
// The covers are drawn here. The video addresses (`contoh-0001`...) are no real videos: YouTube is never asked,
// because the browser that takes the pictures answers with contoh-video.html in its place.
import { site } from '../contoh.mjs'

const session = site(process.argv[2])
const cover = (sky, main, second, drawing) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="${sky}"/><circle cx="540" cy="70" r="120" fill="${second}" opacity=".35"/><rect y="280" width="640" height="80" fill="${main}" opacity=".25"/>${drawing}</svg>`).toString('base64')
const COURSES = [
  { title: 'Memasak Rumahan untuk Pemula', description: 'Belajar memasak dari nol, dengan bahan yang mudah dicari di pasar.\n\n- Mengenal alat dan bumbu dapur\n- Menumis, merebus, dan menggoreng\n- Menu lengkap untuk satu minggu',
    image_url: cover('#fbe9d7', '#b4532a', '#f2a65a', '<path d="M170 190h260v50a70 70 0 0 1-70 70H240a70 70 0 0 1-70-70z" fill="#3d4a5c"/><path d="M430 205h110a14 14 0 0 1 0 28H430z" fill="#6b4a36"/><path d="M190 190c10-50 50-60 70-30 20-40 70-40 80 0 30-20 60 0 60 30z" fill="#e4633a"/><circle cx="250" cy="172" r="14" fill="#6fa55b"/><circle cx="330" cy="166" r="16" fill="#f6d35b"/><path d="M240 110q-14-22 0-44M300 100q-14-22 0-44M360 110q-14-22 0-44" stroke="#fff" stroke-width="8" fill="none" stroke-linecap="round"/>'),
    topics: [['Persiapan', ['Selamat datang di kelas', 'Alat dapur yang benar-benar dipakai', 'Mengenal bumbu dasar']], ['Teknik dasar', ['Memegang pisau dengan aman', 'Menumis bumbu sampai harum', 'Merebus sayur agar tetap hijau', 'Menggoreng tanpa banyak minyak']], ['Menu seminggu', ['Tumis kangkung', 'Sup ayam bening', 'Tempe orek kering']]] },
  { title: 'Foto Produk dengan HP', description: 'Membuat foto jualan yang rapi hanya dengan HP dan cahaya jendela.',
    image_url: cover('#e2ecf5', '#2f5d8a', '#8fb8de', '<rect x="230" y="70" width="170" height="250" rx="24" fill="#26384d"/><rect x="246" y="96" width="138" height="190" rx="8" fill="#cfe3f5"/><path d="M280 240h70l-8-70h-54z" fill="#e98a5b"/><path d="M298 170c0-34 34-34 34 0" stroke="#26384d" stroke-width="7" fill="none"/><circle cx="315" cy="303" r="8" fill="#8fb8de"/>'),
    topics: [['Cahaya', ['Mencari cahaya jendela', 'Memakai karton putih']], ['Memotret', ['Tiga sudut yang selalu dipakai', 'Latar yang tidak mengganggu', 'Merapikan foto di HP']]] },
  { title: 'Menjahit Tas Kain', description: 'Dari memotong kain sampai tas siap dipakai.',
    image_url: cover('#efe6f4', '#6d4a86', '#c3a1da', '<path d="M210 150h220l24 160H186z" fill="#8a62a8"/><path d="M260 150c0-90 120-90 120 0" stroke="#5b3d72" stroke-width="14" fill="none"/><path d="M200 210h240" stroke="#efe6f4" stroke-width="5" stroke-dasharray="16 12"/><circle cx="320" cy="255" r="20" fill="#f3c567"/>'),
    topics: [['Bahan dan pola', ['Memilih kain', 'Membuat pola sederhana']], ['Menjahit', ['Jahitan lurus yang rapi', 'Memasang tali', 'Menyelesaikan tepi kain']]] },
  { title: 'Kebun Sayur di Pot', description: 'Menanam sayur di teras yang sempit.',
    image_url: cover('#e4f1e3', '#3c7a47', '#a3cf9b', '<path d="M240 220h160l-22 100H262z" fill="#c26b43"/><path d="M228 200h184v28H228z" fill="#a95733"/><path d="M320 200V120M320 170c-60 0-80-40-76-70 40 0 76 20 76 70zm0-20c60 0 80-40 76-70-40 0-76 20-76 70z" fill="#5aa15f" stroke="#3c7a47" stroke-width="6"/>'),
    topics: [['Mulai menanam', ['Memilih pot dan tanah', 'Menyemai benih', 'Menyiram secukupnya']], ['Panen', ['Tanda sayur siap dipanen', 'Menanam lagi']]] },
]

const admin = session()
await admin.admin()
if ((await admin.get('/api/admin/lms/courses')).items?.length) throw new Error('Database ini sudah berisi kursus.')
await admin.put('/api/admin/settings/site', { changes: { 'site.title': 'Kelas Contoh' } })
let video = 0
const made = []
for (const { topics, ...course } of COURSES) {
  const slug = course.title.toLowerCase().replaceAll(' ', '-')
  const { id } = await admin.post('/api/admin/lms/courses', { ...course, slug, status: 'published' })
  await admin.post(`/api/admin/lms/courses/${id}/import`, { topics: topics.map(([title, lessons]) => ({ title, lessons: lessons.map(name => { video++; return { title: name, video_url: `https://youtu.be/contoh-${String(video).padStart(4, '0')}`, duration_seconds: 240 + video * 47 % 420 } }) })) })
  made.push({ id, slug })
}
const lessonsOf = async id => (await admin.get(`/api/admin/lms/courses/${id}`)).topics.flatMap(topic => topic.lessons)

// The member of the pictures.
await admin.post('/api/admin/users', { username: 'rani', password: 'Password123!@#', role: 'member' })
const rani = session()
await rani.post('/api/auth/login', { username: 'rani', password: 'Password123!@#' })
await rani.post('/api/auth/password', { currentPassword: 'Password123!@#', newPassword: 'Contoh-Kursus-1' })
await rani.post('/api/auth/login', { username: 'rani', password: 'Contoh-Kursus-1' })
for (const [index, done] of [[0, 4], [1, 2], [2, 5]]) {
  await rani.post(`/api/lms/courses/${made[index].id}/enrollment`)
  const lessons = await lessonsOf(made[index].id)
  for (const lesson of lessons.slice(0, done)) await rani.put(`/api/lms/lessons/${lesson.id}/completion`, { done: true })
  if (index === 0) await rani.put(`/api/lms/lessons/${lessons[4].id}/note`, { note: 'Api kecil dulu, bawang jangan sampai cokelat.\nMasukkan cabai paling akhir.' })
}
console.log(made.map(one => one.slug).join(' '))

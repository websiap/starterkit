// TC-37: 300 participants take an exam at the same time against a running `bun run dev`, and no save may fail.
//   bun scripts/ujian-load.ts [--url http://localhost:5320] [--people 300] [--ramp 60] [--every 60] [--saves 2]
// Times are seconds. The defaults are the pace of SPEC 14 (about 3 minutes); `--ramp 15 --every 10` is a harder, quicker run.
// Local only: it signs in with the local development account, and refuses any other host.
export {}
const args = process.argv.slice(2)
const option = (name: string, fallback: string) => { const at = args.indexOf(`--${name}`); return at < 0 ? fallback : args[at + 1] ?? fallback }
const url = option('url', 'http://localhost:5320'), people = Number(option('people', '300')), ramp = Number(option('ramp', '60')), every = Number(option('every', '60')), saves = Number(option('saves', '2'))
if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname)) throw new Error('Only against a local dev server.')

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
const took: Record<string, number[]> = {}, failed: string[] = []
class Client {
  cookies = new Map<string, string>()
  async call<T>(what: string, method: string, path: string, body?: unknown): Promise<T> {
    const from = performance.now()
    const response = await fetch(url + path, { method, headers: { Origin: url, 'Content-Type': 'application/json', Cookie: [...this.cookies].map(pair => pair.join('=')).join('; ') }, body: body === undefined ? undefined : JSON.stringify(body) })
    const answer = await response.text()
    ;(took[what] ??= []).push(performance.now() - from)
    for (const line of response.headers.getSetCookie()) { const [name, value] = line.split(';')[0]!.split('='); this.cookies.set(name!, value!) }
    if (!response.ok) { failed.push(`${what}: ${response.status} ${answer.slice(0, 200)}`); throw new Error(`${what} failed: ${response.status} ${answer.slice(0, 200)}`) }
    return JSON.parse(answer) as T
  }
}

const admin = new Client(), account = { username: 'admin', password: 'Password123!@#' }
await admin.call('admin', 'POST', '/api/auth/login', account).catch(() => { failed.length = 0; return admin.call('admin', 'POST', '/api/auth/register', account) })
const run = Date.now().toString(36)
const post = <T>(path: string, body: unknown) => admin.call<T>('prepare', 'POST', `/api/ujian/${path}`, body)
const bank = await post<{ id: number }>('banks', { name: `Uji beban ${run}`, subject: 'Uji beban' })
const ids: number[] = []
for (let i = 1; i <= 40; i++) {
  ids.push((await post<{ id: number }>(`banks/${bank.id}/questions`, i % 10
    ? { type: 'single', body: `Soal nomor ${i}. ${'Bacalah pernyataan berikut dengan teliti. '.repeat(5)}`, points: 1, content: { options: ['satu', 'dua', 'tiga', 'empat', 'lima'].map((t, n) => ({ t: `Pilihan ${t}`, ok: n === i % 5 })) } }
    : { type: 'essay', body: `Uraian nomor ${i}`, points: 5, content: { rubric: '' } })).id)
}
const exam = await post<{ id: number }>('exams', { title: `Uji beban ${run}` })
await admin.call('prepare', 'PUT', `/api/ujian/exams/${exam.id}`, { settings: { minutes: 90, least: 0 } })
await post(`exams/${exam.id}/questions`, { ids }); await post(`exams/${exam.id}/publish`, {})
const group = await post<{ id: number }>('groups', { name: `Uji beban ${run}` })
const participants: { number: string; pin: string }[] = []
for (let i = 0; i < people; i += 20) participants.push(...await Promise.all(Array.from({ length: Math.min(20, people - i) }, async (_, k) => {
  const number = `BEBAN-${run}-${i + k + 1}`
  return { number, pin: (await post<{ pin: string }>('participants', { number, name: `Peserta beban ${i + k + 1}`, group_id: group.id })).pin }
})))
console.log(`Prepared in ${(performance.now() / 1000).toFixed(0)} s.`)
const session = await post<{ code: string }>(`exams/${exam.id}/sessions`, { name: 'Beban', entry: 'registered', groups: [group.id], starts_at: new Date(Date.now() - 60_000).toISOString(), ends_at: new Date(Date.now() + 7200_000).toISOString() })

type Page = { paper: { questions: { id: number; type: string }[] }; revision: number; answers: Record<string, unknown>; status: string }
let lost = 0
const began = Date.now()
const results = await Promise.allSettled(participants.map(async (person, n) => {
  await sleep(n / people * ramp * 1000)
  const me = new Client()
  await me.call('login', 'POST', '/api/ujian/p/login', person)
  await me.call('me', 'GET', '/api/ujian/p/me')
  await me.call('link', 'GET', `/api/ujian/p/link/${session.code}`)
  const { id } = await me.call<{ id: number }>('start', 'POST', `/api/ujian/p/link/${session.code}/start`, {})
  const { paper } = await me.call<Page>('read', 'GET', `/api/ujian/p/attempts/${id}`)
  const answers: Record<string, unknown> = {}
  let revision = 0
  for (let round = 0; round < saves; round++) {
    await sleep(every * 1000)
    for (const question of paper.questions.slice(0, Math.ceil(paper.questions.length * (round + 1) / saves))) answers[question.id] = question.type === 'essay' ? 'Jawaban uraian. '.repeat(30) : (question.id + n) % 5
    await me.call('save', 'PUT', `/api/ujian/p/attempts/${id}`, { revision: ++revision, answers, flags: {}, plays: {} })
  }
  const back = await me.call<Page>('read', 'GET', `/api/ujian/p/attempts/${id}`)
  if (JSON.stringify(Object.entries(back.answers).sort()) !== JSON.stringify(Object.entries(answers).map(([key, value]) => [key, value]).sort()) || back.revision !== revision) lost++
  await me.call('submit', 'POST', `/api/ujian/p/attempts/${id}/submit`, { revision: ++revision, answers, flags: {}, plays: {} })
}))

const seconds = (Date.now() - began) / 1000, unfinished = results.filter(result => result.status === 'rejected').length
let requests = 0
console.log(`${people} participants, ${ramp} s to start, a save every ${every} s, ${saves} saves: ${seconds.toFixed(0)} s`)
for (const what of ['login', 'me', 'link', 'start', 'read', 'save', 'submit']) {
  const list = (took[what] ?? []).sort((a, b) => a - b), at = (share: number) => (list[Math.min(list.length - 1, Math.floor(list.length * share))] ?? 0).toFixed(0)
  requests += list.length
  console.log(`  ${what.padEnd(7)} ${String(list.length).padStart(5)}  median ${at(0.5)} ms, 95% ${at(0.95)} ms, slowest ${at(1)} ms`)
}
console.log(`Requests per participant besides saves: ${((requests - (took.save?.length ?? 0)) / people).toFixed(1)} (SPEC 14: 30 usual, 36 worst; the pages, files, and socket come on top)`)
console.log(`Failed requests: ${failed.length}; unfinished: ${unfinished}; attempts whose answers came back different: ${lost}`)
for (const line of failed.slice(0, 5)) console.log(`  ${line}`)
process.exit(failed.length || unfinished || lost ? 1 : 0)

/** @jsxImportSource react */
// The page of the public link. Apart from the app, so a phone loads little; the timetable is in the page (routes/public/j).
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Published } from '../../contract'
import { Viewer, choiceParams, readChoice, type Choice } from './Viewer'

const data: Published | null = JSON.parse(document.getElementById('jadwal-data')!.textContent!), KEPT = 'jadwal'
const addressOf = (choice: Choice | null) => `${location.pathname}?${new URLSearchParams(choiceParams(choice))}`.replace(/\?$/, '')
/** What was chosen last time on this device; the storage can be off. */
const kept = { read: () => { try { return localStorage.getItem(KEPT) ?? '' } catch { return '' } }, write: (text: string) => { try { localStorage.setItem(KEPT, text) } catch { /* then it asks again next time */ } } }

function Page({ data }: { data: Published }) {
  const [choice, setChoice] = useState(() => readChoice(data, new URLSearchParams(location.search)) ?? readChoice(data, new URLSearchParams(kept.read())))
  useEffect(() => {
    history.replaceState(null, '', addressOf(choice))
    const back = () => setChoice(readChoice(data, new URLSearchParams(location.search)))
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  function choose(next: Choice | null) {
    kept.write(new URLSearchParams(choiceParams(next)).toString())
    history.pushState(null, '', addressOf(next))
    setChoice(next)
    window.scrollTo(0, 0)
  }
  return <Viewer data={data} choice={choice} onChoose={choose} />
}

document.title = data?.school ? `Jadwal ${data.school}` : 'Jadwal pelajaran'
createRoot(document.getElementById('jadwal')!).render(<main className="mx-auto min-h-svh max-w-6xl space-y-5 p-4 sm:p-6">
  <header><h1 className="text-lg font-semibold">{data?.school || 'Jadwal pelajaran'}</h1>{data?.city && <p className="text-sm text-muted-foreground">{data.city}</p>}</header>
  {data ? <Page data={data} /> : <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Jadwal belum diterbitkan.</p>}
</main>)

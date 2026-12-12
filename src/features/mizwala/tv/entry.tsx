/** @jsxImportSource react */
// The TV display (/tv): clock with the clock guard, today's prayer times and Hijri date computed here from the
// mosque's settings (public settings embedded in the page, so they are cached with it), the next-prayer countdown, one
// bundled slide, and the service worker for offline starts. Declared month starts, the manual schedule, pairing and
// the content snapshot come with phase 3.
import { useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { siteTitle } from '@/features/site/title'
import { getPublicSettings } from '@/ui/site'
import { advanceClock, parseClockState, readClock, syncClock, type ClockState } from './clock'
import { prayerConfig } from '../lib/config'
import { hijriDate, hijriLabel, holidayOn } from '../lib/hijri'
import { addDays, dayTimes, hhmm, hhmmss, mosqueDate, mosqueSeconds, nextPrayer, PRAYER_LABELS, PRAYER_ORDER } from '../lib/prayer'
import { TV_CSS } from './style'
import slideUrl from './slide.svg'

const SETTINGS = getPublicSettings()
const CONFIG = prayerConfig(SETTINGS)
const PLACE = CONFIG.place
const ADDRESS = typeof SETTINGS['mizwala.address'] === 'string' ? SETTINGS['mizwala.address'] : ''
const CLOCK_KEY = 'mizwala.clock'
const SYNC_EVERY_MS = 5 * 60_000
const SAVE_EVERY_MS = 60_000
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

function loadClock() {
  try { return parseClockState(localStorage.getItem(CLOCK_KEY)) } catch { return null }
}
function saveClock(state: ClockState | null) {
  try { if (state) localStorage.setItem(CLOCK_KEY, JSON.stringify(state)) } catch { /* storage full or blocked: keep running */ }
}

async function fetchClock(): Promise<ClockState> {
  const sent = Date.now()
  const response = await fetch('/api/tv/time', { cache: 'no-store' })
  const received = Date.now()
  if (!response.ok) throw new Error(`time ${response.status}`)
  const { now } = await response.json() as { now?: unknown }
  if (typeof now !== 'number' || !Number.isFinite(now)) throw new Error('time: bad answer')
  return syncClock(now, sent, received)
}

/** Registers the offline worker and hands it what this page already loaded (it did not control the first load). */
async function registerWorker() {
  if (!('serviceWorker' in navigator)) return
  try {
    await navigator.serviceWorker.register('/tv-sw.js', { scope: '/tv' })
    await navigator.storage?.persist?.()
    const worker = (await navigator.serviceWorker.ready).active
    const assets = performance.getEntriesByType('resource').map(entry => entry.name)
    worker?.postMessage({ type: 'MIZWALA_WARM', assets })
  } catch (error) {
    console.warn('Mizwala: service worker unavailable', error)
  }
}

function dateLabel(nowMs: number) {
  const { year, month, day } = mosqueDate(nowMs, PLACE.utcOffsetMin)
  return `${DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${day} ${MONTHS[month - 1]} ${year}`
}

function App() {
  const [clock, setClock] = useState<ClockState | null>(loadClock)
  const [deviceMs, setDeviceMs] = useState(() => Date.now())
  const [online, setOnline] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const tick = () => { setDeviceMs(Date.now()); timer = setTimeout(tick, 1005 - (Date.now() % 1000)) }
    tick()
    void registerWorker()
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    let stopped = false
    const sync = async () => {
      try {
        const next = await fetchClock()
        if (stopped) return
        setClock(next)
        saveClock(next)
        setOnline(true)
      } catch {
        if (!stopped) setOnline(false)
      }
    }
    const offline = () => setOnline(false)
    void sync()
    const interval = setInterval(sync, SYNC_EVERY_MS)
    window.addEventListener('online', sync)
    window.addEventListener('offline', offline)
    return () => { stopped = true; clearInterval(interval); window.removeEventListener('online', sync); window.removeEventListener('offline', offline) }
  }, [])

  const reading = readClock(clock, deviceMs)

  useEffect(() => {
    const next = advanceClock(clock, reading)
    if (next && clock && next.lastGoodMs - clock.lastGoodMs >= SAVE_EVERY_MS) { setClock(next); saveClock(next) }
  }, [deviceMs]) // eslint-disable-line react-hooks/exhaustive-deps

  const today = mosqueDate(reading.nowMs, PLACE.utcOffsetMin)
  const todayKey = `${today.year}-${today.month}-${today.day}`
  const [times, tomorrow] = useMemo(() => {
    return [dayTimes(today, PLACE, CONFIG.options), dayTimes(addDays(today, 1), PLACE, CONFIG.options)]
  }, [todayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!reading.trusted) {
    return <div className="tv-warn" role="alert">
      <h1>Jam perangkat belum benar</h1>
      <p>Jam TV lebih awal dari waktu terakhir yang diketahui benar, kemungkinan karena listrik sempat padam. Jadwal sholat disembunyikan supaya tidak salah.</p>
      <p>Sambungkan internet sebentar atau atur jam TV.</p>
    </div>
  }

  const seconds = mosqueSeconds(reading.nowMs, PLACE.utcOffsetMin)
  const next = nextPrayer(times, tomorrow, seconds)
  const hijri = hijriDate(today, CONFIG.hijriCorrection)
  const holiday = holidayOn(hijri)
  const status = online ? 'Online' : reading.synced ? 'Offline · konten tersimpan' : 'Offline · belum pernah sinkron'

  return <div className="tv">
    <aside className="tv-side">
      <div className="tv-name">{siteTitle(SETTINGS)}</div>
      {ADDRESS && <div className="tv-address">{ADDRESS}</div>}
      <div className="tv-clock">{hhmmss(seconds)}</div>
      <div className="tv-date">{dateLabel(reading.nowMs)} · {CONFIG.zoneLabel}<br />{hijriLabel(hijri)}{holiday && <> · {holiday}</>}</div>
      <div className="tv-rows">
        {PRAYER_ORDER.filter(key => (key !== 'imsak' || CONFIG.showImsak) && (key !== 'terbit' || CONFIG.showTerbit)).map(key => <div key={key} className={key === next.key ? 'tv-row on' : 'tv-row'}>
          <span>{PRAYER_LABELS[key]}</span><span>{hhmm(times[key])}</span>
        </div>)}
      </div>
    </aside>
    <main className="tv-main">
      <div className="tv-stage">
        <img src={slideUrl} alt="" />
        <div className="tv-top">
          <div className="tv-next">Menuju <b>{PRAYER_LABELS[next.key]}</b><span>{hhmmss(next.inSeconds)}</span></div>
          <div className="tv-chip">{status}</div>
        </div>
        <div className="tv-caption"><small>Mizwala</small><strong>Uji kelayakan: layar ini tetap jalan tanpa internet.</strong></div>
      </div>
      <div className="tv-ticker">{ADDRESS || siteTitle(SETTINGS)}</div>
    </main>
  </div>
}

const style = document.createElement('style')
style.textContent = TV_CSS
document.head.appendChild(style)
createRoot(document.getElementById('spa-root')!).render(<App />)

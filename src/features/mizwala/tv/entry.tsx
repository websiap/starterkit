/** @jsxImportSource react */
// The TV display (/tv). This file works out what the screen shows this second (prayer times, Hijri date, phase, slides,
// sound), then draws one of: the clock warning, the pairing code, the sleep screen, a full-screen phase, or the normal
// screen in the TV's template (tv/templates.tsx). Content comes from the last snapshot the screen received (kept in
// localStorage; the page's embedded public settings until the first one). An unpaired screen shows a pairing code; a
// revoked one keeps its content and shows a new code in a corner.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { brandOf } from '@/features/brand/brand'
import { getPublicSettings } from '@/ui/site'
import { adzanFile, adzanSeconds, audioAt, EMPTY_AUDIO, SILENT_PHASES, type AudioCue } from '../lib/audio'
import { displayConfig, prayerConfig, tvName, type DisplayConfig } from '../lib/config'
import { hijriDate, hijriLabel, holidayOn, nextBigDay } from '../lib/hijri'
import { EMPTY_INFO, fridaySlideDue, OFFICER_PRAYERS, slideHasContent, tickerValues, upcomingFriday, type OfficerPrayer } from '../lib/info'
import { isLight } from '../lib/look'
import { iqomahMinute, nearPrayer, phaseAt, type PhaseId, type PhaseState } from '../lib/phases'
import { addDays, dayTimes, hhmm, isoDate, mosqueDate, mosqueSeconds, nextPrayer, OBLIGATORY, PRAYER_LABELS, sincePrevious, type MosqueDate, type Obligatory, type PrayerKey } from '../lib/prayer'
import { manualDay } from '../lib/schedule-csv'
import { tarawihTonight } from '../lib/seasonal'
import { driftPosition, sleeping } from '../lib/sleep'
import { activeSlides, type ScreenSlide } from '../lib/slides'
import { fillTicker, type TickerItem } from '../lib/ticker'
import { useAudioPlayer } from './audio-player'
import { Qr } from './Qr'
import { PREVIEW, registerWorker, TEST_SECONDS, useClock, usePreview, useScreen, type Paired } from './screen'
import { AUTO_FRIDAY, useSlides } from './slides'
import { TV_CSS } from './style'
import { TemplateScreen, type View } from './templates'
import { reloadFor } from './update'

const EMBEDDED = getPublicSettings()
const NONE: ScreenSlide[] = []
const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

function dateLabel({ year, month, day }: MosqueDate) {
  return `${DAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}, ${day} ${MONTHS[month - 1]} ${year}`
}

const pairUrl = (code: string) => `${location.origin}/admin/mizwala/layar?code=${code}`
const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`
const pad = (n: number) => String(n).padStart(2, '0')
/** Time left: `4:05:09`, or `05:09` below an hour. */
const countdown = (seconds: number) => `${seconds >= 3600 ? `${Math.floor(seconds / 3600)}:` : ''}${pad(Math.floor(seconds % 3600 / 60))}:${pad(seconds % 60)}`

/** Landscape or portrait, by the shape of the screen. */
function useShape(): View['shape'] {
  const shape = () => window.innerHeight > window.innerWidth ? 'pt' : 'ls'
  const [current, setCurrent] = useState<View['shape']>(shape)
  useEffect(() => {
    const update = () => setCurrent(shape())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return current
}

/** Against burn-in: the whole picture moves around a small square, one corner a minute. */
const SHIFTS = [[-.35, -.35], [.35, -.35], [.35, .35], [-.35, .35]]

/** Three short beeps through Web Audio (no file to cache). Silent when the kiosk browser blocks audio. */
function beep() {
  try {
    const context = new AudioContext()
    for (let i = 0; i < 3; i++) {
      const tone = context.createOscillator(), gain = context.createGain()
      tone.frequency.value = 880
      gain.gain.setValueAtTime(0.25, context.currentTime + i * 0.35)
      gain.gain.setValueAtTime(0, context.currentTime + i * 0.35 + 0.2)
      tone.connect(gain).connect(context.destination)
      tone.start(context.currentTime + i * 0.35)
      tone.stop(context.currentTime + i * 0.35 + 0.2)
    }
    setTimeout(() => void context.close(), 1500)
  } catch { /* no audio */ }
}

/** The full-screen phase views, the same in every template. Normal and syuruq have none (syuruq is a strip on the normal screen). */
function PhaseScreen({ phase, label, imam, clock, display, shape }: { phase: PhaseState; label: string; imam?: string; clock: string; display: DisplayConfig; shape: View['shape'] }) {
  const time = <div className="clock">{clock}</div>
  switch (phase.id) {
    case 'menjelang': return <div className={`ph ${shape}`}><em>Menjelang adzan</em><h1>{label}</h1><div className="count">{countdown(phase.endsIn)}</div>{time}</div>
    case 'adzan': return <div className={`ph adzan ${shape}`}><em>Waktunya adzan</em><h1>{label}</h1><p>Mari hentikan aktivitas dan jawab panggilan adzan.</p>{time}</div>
    case 'iqomah': return <div className={`ph ${shape}`}><em>Menuju iqomah {label}</em><div className="count">{countdown(phase.endsIn)}</div>{imam && <div className="im">Imam: {imam}</div>}{display.iqomahMessage && <p>{display.iqomahMessage}</p>}</div>
    case 'tarawih': return <div className="ph dark"><h1>Sholat tarawih</h1>{time}</div>
    case 'khutbah': return <div className="ph dark"><h1>Khutbah Jumat sedang berlangsung</h1><p>Mohon tidak berbicara dan matikan nada dering.</p>{time}</div>
    case 'sholat': return <div className="ph dark">{display.sholatScreen === 'calm' && <h1>Sholat {label}</h1>}{display.sholatScreen !== 'black' && time}</div>
    default: return null
  }
}

function Ticker({ items, fallback, secondsPer100 }: { items: TickerItem[]; fallback: string; secondsPer100: number }) {
  if (!items.length) return <div className="belt"><span>{fallback}</span></div>
  const length = items.reduce((sum, item) => sum + item.label.length + item.text.length + 6, 0)
  return <div className="belt"><span className="run" style={{ ['--dur' as string]: `${Math.max(12, Math.round(length * secondsPer100 / 100) + 8)}s` }}>
    {items.map((item, index) => <span key={index}>{index > 0 && <i>•</i>}{item.label && <b>{item.label}</b>}{item.text}</span>)}
  </span></div>
}

function App() {
  const { deviceMs, reading } = useClock()
  const screen = useScreen()
  const preview = usePreview()
  const { stored, pending } = screen
  const paired: Paired = PREVIEW ? 'yes' : screen.paired
  const online = PREVIEW || screen.online
  const test = PREVIEW ? (preview?.phase ? { phase: preview.phase, startedMs: preview.startedMs } : null) : screen.test
  const lastPhase = useRef<PhaseId>('normal')

  useEffect(() => { if (!PREVIEW) void registerWorker() }, [])

  const content = PREVIEW ? preview?.content : stored?.data
  const settings = content?.settings ?? EMBEDDED
  const config = useMemo(() => prayerConfig(settings), [settings])
  const display = useMemo(() => displayConfig(settings, content?.look), [settings, content])
  const minuteKey = Math.floor(reading.nowMs / 60_000)
  const place = config.place
  const today = mosqueDate(reading.nowMs, place.utcOffsetMin)
  const todayIso = isoDate(today)
  const [times, tomorrow] = useMemo(() => {
    const manual = (date: MosqueDate) => manualDay(content?.schedule.find(row => row.date === isoDate(date))) ?? undefined
    const next = addDays(today, 1)
    return [dayTimes(today, place, config.options, manual(today)), dayTimes(next, place, config.options, manual(next))]
  }, [todayIso, config, content]) // eslint-disable-line react-hooks/exhaustive-deps

  const seconds = mosqueSeconds(reading.nowMs, place.utcOffsetMin)
  const friday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay() === 5
  const next = nextPrayer(times, tomorrow, seconds)
  const nextObligatory = next.key as Obligatory
  const audio = content?.audio ?? EMPTY_AUDIO
  const info = useMemo(() => ({ ...EMPTY_INFO, ...content?.info }), [content])
  // Tarawih: tonight is listed in the Ramadhan table, or tomorrow is in Ramadhan by the Hijri calendar.
  const tarawih = tarawihTonight(info.nights, todayIso, hijriDate(addDays(today, 1), config.hijriCorrection, content?.monthStarts).month)
  const durations = useMemo(() => Object.fromEntries((content?.media ?? []).flatMap(item => item.durationS ? [[item.id, item.durationS]] : [])) as Record<string, number>, [content])
  const phases = useMemo(() => ({ ...display.phases, adzanSec: adzanSeconds(audio.adzan, durations) }), [display, audio, durations])
  const phase: PhaseState = test
    ? { id: test.phase, prayer: nextObligatory, endsIn: PREVIEW ? 300 - (Math.floor((deviceMs - test.startedMs) / 1000) % 300) : Math.max(0, TEST_SECONDS - Math.floor((deviceMs - test.startedMs) / 1000)) }
    : phaseAt(times, seconds, friday, phases, tarawih)
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay()
  const minute = Math.floor(seconds / 60)
  const asleep = !PREVIEW && !test && sleeping(display.sleep, minute, times, phase.id)
  // The officers shown by {imam} and {muadzin}, and the imam on the iqomah screen: of the prayer under way, else of the coming one today.
  const inPrayer = phase.id !== 'normal' && phase.id !== 'syuruq' && OFFICER_PRAYERS.includes(phase.prayer as OfficerPrayer)
  const officerPrayer = inPrayer ? phase.prayer as OfficerPrayer : OFFICER_PRAYERS.find(key => times[key] * 60 > seconds) ?? null
  const values = useMemo(() => tickerValues(info, { date: todayIso, weekday, next: officerPrayer, dayNumber: Math.floor(Date.UTC(today.year, today.month - 1, today.day) / 86_400_000) }),
    [info, todayIso, officerPrayer]) // eslint-disable-line react-hooks/exhaustive-deps
  const tickerItems = useMemo(() => fillTicker(content?.ticker ?? [], values), [content, values])
  const slides = useMemo(() => {
    const due = activeSlides(content?.slides ?? [], { date: todayIso, weekday, minute, online: online === true }).filter(slide => slideHasContent(slide, info, todayIso, weekday))
    const autoFriday = display.fridaySlide && fridaySlideDue(weekday, minute, times.maghrib, times.dzuhur) && upcomingFriday(info.friday, todayIso) && !due.some(slide => slide.exclusive || slide.type === 'friday')
    return autoFriday ? [AUTO_FRIDAY, ...due] : due
  }, [content, todayIso, minuteKey, online, display.fridaySlide, times]) // eslint-disable-line react-hooks/exhaustive-deps
  const label = (key: PrayerKey | null) => !key ? '' : key === 'dzuhur' && friday ? 'Jumat' : PRAYER_LABELS[key]

  const calendar = useMemo(() => {
    const hijri = hijriDate(today, config.hijriCorrection, content?.monthStarts)
    const coming = nextBigDay(today, config.hijriCorrection, content?.monthStarts)
    return { hijri: hijriLabel(hijri), event: holidayOn(hijri) ?? (coming && (coming.days === 1 ? `Besok ${coming.name}` : `${coming.days} hari menuju ${coming.name}`)) }
  }, [todayIso, config, content]) // eslint-disable-line react-hooks/exhaustive-deps

  // The last 15 minutes before a prayer belong to the countdown. The preview shows this only when asked, so an admin
  // always sees the slides.
  const near = PREVIEW ? preview?.near === true && !test : phase.id === 'normal' && nearPrayer(next.inSeconds)
  const left = PREVIEW && near ? 12 * 60 - Math.floor((deviceMs - preview!.startedMs) / 1000) % (12 * 60) : next.inSeconds
  const hidden = near || asleep || !reading.trusted || display.template === 'fokus' || (phase.id !== 'normal' && phase.id !== 'syuruq')
  const playing = useSlides(hidden ? NONE : slides)
  const shape = useShape()

  // Audio: the adzan file in the Adzan phase (also in "Uji di TV"), else the playlist due, except while the congregation
  // is quiet. Keys carry the date, so a playlist stopped or skipped today still plays tomorrow.
  let cue: AudioCue | null = null
  if (!PREVIEW && reading.trusted && phase.id === 'adzan' && phase.prayer) {
    const file = adzanFile(audio.adzan, phase.prayer)
    const length = test ? TEST_SECONDS : phases.adzanSec[phase.prayer] ?? phases.adzanMin * 60
    const into = Math.max(0, length - phase.endsIn)
    const key = test ? `test-${test.startedMs}` : `${todayIso}/adzan-${phase.prayer}`
    if (file) cue = { windowKey: key, itemKey: `${key}#0`, mediaId: file, offset: into, late: into, catchUp: false }
  } else if (!PREVIEW && reading.trusted && !test && !SILENT_PHASES.includes(phase.id)) {
    const due = audioAt(audio, { times, seconds, weekday, friday, phases, durations })
    if (due) cue = { ...due, windowKey: `${todayIso}/${due.windowKey}`, itemKey: `${todayIso}/${due.itemKey}` }
  }
  const sound = useAudioPlayer(cue, screen.audioStop)

  useEffect(() => {
    const previous = lastPhase.current
    lastPhase.current = phase.id
    if (display.beep && !PREVIEW && reading.trusted && !sound.playing && ((phase.id === 'menjelang' && previous !== 'menjelang') || (phase.id === 'sholat' && previous === 'iqomah'))) beep()
  }, [phase.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // A newer build is waiting: reload while nothing time-critical shows (online, normal phase, no test).
  const idle = !PREVIEW && screen.online && phase.id === 'normal' && !test
  useEffect(() => { if (screen.update && idle) reloadFor(screen.update) }, [screen.update, idle])

  const root = (className: string, children: React.ReactNode) =>
    <div className={`tv-root p-${display.palette} n${OBLIGATORY.indexOf(phase.prayer ?? nextObligatory)} ${className}`} style={{ ['--s' as string]: display.textScale / 100 }}>{children}</div>

  if (!reading.trusted) {
    return <div className="warn" role="alert">
      <h1>Jam perangkat belum benar</h1>
      <p>Jam TV lebih awal dari waktu terakhir yang diketahui benar, kemungkinan karena listrik sempat padam. Jadwal sholat disembunyikan supaya tidak salah.</p>
      <p>Sambungkan internet sebentar atau atur jam TV.</p>
    </div>
  }

  if (paired === 'no' && !stored) {
    return root('', <div className="pair">
      <div>
        <h1>Pasangkan layar ini</h1>
        <p>Di HP pengurus, pindai kode QR, atau buka menu <b>Layar</b> di halaman admin lalu ketik kodenya.</p>
        <div className="code">{pending ? spaced(pending.code) : '··· ···'}</div>
        <p>Kode berlaku 10 menit dan diganti otomatis.</p>
      </div>
      {pending && <Qr value={pairUrl(pending.code)} label="Kode QR untuk memasangkan layar" />}
    </div>)
  }

  const clock = hhmm(minute)
  if (asleep) {
    const at = driftPosition(minuteKey)
    return root('', <div className="sleep"><div className="clock" style={{ left: `${at.left}%`, top: `${at.top}%` }}>{clock}</div></div>)
  }

  const name = tvName(settings)
  const address = typeof settings['mizwala.address'] === 'string' ? settings['mizwala.address'] : ''
  const logo = display.showLogo ? brandOf(settings).logo : null
  const minor = (['imsak', 'terbit'] as const).filter(key => key === 'imsak' ? config.showImsak : config.showTerbit)
  const view: View = {
    shape, name, address, clock, near,
    logo: logo && (isLight(display.palette) ? logo.light : logo.dark),
    dates: [dateLabel(today), calendar.hijri],
    event: calendar.event,
    next: label(next.key),
    left: countdown(left),
    passed: 1 - left / (sincePrevious(times, nextObligatory, seconds) + next.inSeconds),
    prayers: OBLIGATORY.map(key => {
      const iqomah = display.showIqomah ? iqomahMinute(times, key, friday, phases) : null
      return { key, label: label(key), time: hhmm(times[key]), iqomah: iqomah === null ? null : hhmm(iqomah), next: key === next.key }
    }),
    minor: minor.map(key => ({ key, label: PRAYER_LABELS[key], time: hhmm(times[key]) })),
    slide: playing.slide, alone: playing.alone, onEnd: playing.next,
    info: { info, date: todayIso, weekday, qurbanContact: display.qurbanContact },
  }
  const agenda = content?.agenda.filter(item => item.date === todayIso).map(item => item.name) ?? []
  const items = agenda.length ? [{ label: 'Agenda hari ini', text: agenda.join(' · ') }, ...tickerItems] : tickerItems
  const state = online === false ? (stored ? 'Offline · konten tersimpan' : 'Offline · belum pernah sinkron') : null
  const [dx, dy] = SHIFTS[minute % SHIFTS.length]
  const normal = phase.id === 'normal' || phase.id === 'syuruq'

  return root(`t-${display.template}${near ? ' near' : ''}${view.slide ? '' : ' bare'}${left >= 3600 ? ' hr' : ''}${minor.length ? '' : ' m0'}`, <>
    <div className="scr" style={{ transform: `translate(calc(var(--u)*${dx}),calc(var(--u)*${dy}))` }}>
      {normal ? <>
        <TemplateScreen template={display.template} view={view} />
        {phase.id === 'syuruq'
          ? <div className="tick syuruq">Waktu syuruq: belum masuk waktu sholat Dhuha ({countdown(phase.endsIn)} lagi)</div>
          : <div className="tick"><Ticker items={items} fallback={address || name} secondsPer100={display.tickerSeconds} />{state && <div className="state">{state}</div>}</div>}
      </> : <PhaseScreen phase={phase} label={label(phase.prayer)} imam={values.imam} clock={clock} display={display} shape={shape} />}
    </div>
    {sound.blocked && <div className="sound" role="status">Suara diblokir browser TV · tekan tombol remote atau sentuh layar sekali, atau izinkan suara otomatis di aplikasi kiosk</div>}
    {test && !PREVIEW && <div className="test">Uji tampilan · {TEST_SECONDS - Math.min(TEST_SECONDS, Math.floor((deviceMs - test.startedMs) / 1000))} detik</div>}
    {paired === 'no' && pending && <div className="pair-badge">
      <Qr value={pairUrl(pending.code)} label="Kode QR untuk memasangkan layar" />
      <div><p>Layar ini belum dipasangkan. Kode:</p><div className="code">{spaced(pending.code)}</div></div>
    </div>}
  </>)
}

const style = document.createElement('style')
style.textContent = TV_CSS
document.head.appendChild(style)
createRoot(document.getElementById('spa-root')!).render(<App />)

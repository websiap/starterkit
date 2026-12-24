/** @jsxImportSource react */
// The four templates (docs/mizwala/SPEC.md, "Display templates"), drawn from one `View`. Sizes and places are in
// tv/style.ts. Each has a landscape and a portrait form; the shape of the screen picks one.
import { useLayoutEffect, useRef } from 'react'
import type { Template } from '../lib/look'
import type { Obligatory } from '../lib/prayer'
import type { ScreenSlide } from '../lib/slides'
import { Art } from './Art'
import { Backdrop, SlideView, type InfoContext } from './slides'

export type View = {
  shape: 'ls' | 'pt'
  name: string
  address: string
  logo: string | null
  dates: [string, string]
  /** Today's holiday, or the days to the next big day. */
  event: string | null
  clock: string
  /** The next prayer and the time left to it. */
  next: string
  left: string
  /** How much of the time between the previous adzan and the next one has passed, 0 to 1. */
  passed: number
  prayers: { key: Obligatory; label: string; time: string; iqomah: string | null; next: boolean }[]
  /** Imsak and Terbit, as far as the settings show them. */
  minor: { key: 'imsak' | 'terbit'; label: string; time: string }[]
  /** 15 minutes or less to go: no slides, a larger countdown. */
  near: boolean
  slide: ScreenSlide | null
  /** The only slide: a video then loops. */
  alone: boolean
  onEnd: () => void
  info: InfoContext
}

/** One line at one size. A name longer than its room rests, glides to its end, rests, and glides back. */
function Name({ children }: { children: string }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const measure = () => {
      const outer = box.current, inner = outer?.firstElementChild as HTMLElement | null
      if (!outer || !inner) return
      outer.classList.remove('long')
      if (inner.offsetWidth <= outer.clientWidth) return
      outer.classList.add('long')
      const far = inner.offsetWidth - outer.clientWidth, unit = Math.max(window.innerWidth, window.innerHeight) / 100
      inner.style.setProperty('--d', `${-far}px`)
      inner.style.setProperty('--t', `${Math.max(20, far / unit)}s`) // a glide is a quarter of the cycle: 4u a second
    }
    measure()
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure) }
    const observer = new ResizeObserver(measure) // also when the clock beside it or a loaded logo takes more room
    observer.observe(box.current!)
    observer.observe(box.current!.parentElement!)
    return () => observer.disconnect()
  }, [children])
  return <div className="name" ref={box}><span>{children}</span></div>
}

const Brand = ({ view, address }: { view: View; address?: boolean }) => <div className="brand">
  {view.logo && <img src={view.logo} alt="" />}
  {address ? <div><Name>{view.name}</Name>{view.address && <div className="soft">{view.address}</div>}</div> : <Name>{view.name}</Name>}
</div>
const Dates = ({ view }: { view: View }) => <>{view.dates[0]}<br />{view.dates[1]}</>
const Event = ({ view }: { view: View }) => view.event ? <div className="event">{view.event}</div> : null
const Clock = ({ view }: { view: View }) => <div className="clock">{view.clock}</div>
const Next = ({ view }: { view: View }) => <><em>Menuju {view.next}</em><div className="count">{view.left}</div></>

const Prayers = ({ view, className = '' }: { view: View; className?: string }) => <>{view.prayers.map((prayer, i) =>
  <div key={prayer.key} className={`pr ${className} k${i}${prayer.next ? ' on' : ''}`}><em>{prayer.label}</em><b>{prayer.time}</b>{prayer.iqomah && <small>Iqomah {prayer.iqomah}</small>}</div>)}</>
const Minor = ({ view, className = '' }: { view: View; className?: string }) => view.minor.length > 0
  ? <div className={`pr ${className} minor`}>{view.minor.map(time => <div key={time.key}><em>{time.label}</em><b>{time.time}</b></div>)}</div> : null

function PrayerList({ view }: { view: View }) {
  const minor = (key: 'imsak' | 'terbit') => view.minor.filter(time => time.key === key).map(time =>
    <div key={key} className="pr min"><em>{time.label}</em><b>{time.time}</b><small /></div>)
  return <div className="list">{minor('imsak')}{view.prayers.map((prayer, i) => [
    <div key={prayer.key} className={`pr k${i}${prayer.next ? ' on' : ''}`}><em>{prayer.label}</em><b>{prayer.time}</b><small>{prayer.iqomah && `Iq. ${prayer.iqomah}`}</small></div>,
    ...(i === 0 ? minor('terbit') : []),
  ])}</div>
}

/** Fokus: a tile per prayer, with Terbit after Subuh. A tile without an iqomah keeps its line, so the times stay level. */
function PrayerTiles({ view }: { view: View }) {
  const terbit = view.minor.find(time => time.key === 'terbit'), iqomah = view.prayers.some(prayer => prayer.iqomah)
  return <div className={`ps${terbit ? ' six' : ''}`}>{view.prayers.map((prayer, i) => [
    <div key={prayer.key} className={`pr tile k${i}${prayer.next ? ' on' : ''}`}><em>{prayer.label}</em><b>{prayer.time}</b>{iqomah && <small>{prayer.iqomah && `Iqomah ${prayer.iqomah}`}</small>}</div>,
    ...(i === 0 && terbit ? [<div key="terbit" className="pr tile sun"><em>{terbit.label}</em><b>{terbit.time}</b>{iqomah && <small />}</div>] : []),
  ])}</div>
}

const Slide = ({ view }: { view: View }) => view.slide && <SlideView key={view.slide.id} slide={view.slide} alone={view.alone} onEnd={view.onEnd} ctx={view.info} />

const TEMPLATES: Record<Template, (props: { view: View }) => React.ReactNode> = {
  mozaik: ({ view }) => <div className={`body ${view.shape}`}>
    <div className="tile a"><Brand view={view} /><Clock view={view} /><div className="soft"><Dates view={view} /></div><Event view={view} /></div>
    <div className="tile b"><Next view={view} /></div>
    {view.slide && <div className="tile c"><Slide view={view} /></div>}
    <div className="d"><Minor view={view} className="tile" /><Prayers view={view} className="tile" /></div>
  </div>,
  panggung: ({ view }) => <div className={`body ${view.shape}`}>
    <div className="bg">{view.slide ? <Backdrop slide={view.slide} /> : <Art />}</div>
    {view.slide && <div className="stage"><Slide view={view} /></div>}
    <div className="top"><Brand view={view} address /><div className="mid"><Dates view={view} />{view.event && <><br /><span className="event">{view.event}</span></>}</div><Clock view={view} /></div>
    {view.near && <div className="big"><Next view={view} /></div>}
    <div className="bot">{!view.near && <div className="cd"><Next view={view} /></div>}<Prayers view={view} />{view.shape === 'pt' && <Minor view={view} />}</div>
  </div>,
  fokus: ({ view }) => <div className={`body ${view.shape}`}>
    <div className="hd"><div><Brand view={view} /><Event view={view} /></div><div>{view.dates[0]}<br /><span className="soft">{view.dates[1]}</span></div></div>
    <div className="main"><Clock view={view} /><div className="nx"><em>Menuju {view.next}</em><div className="count">{view.left.slice(0, -3)}<i>{view.left.slice(-3)}</i></div>
      <div className="prog"><div style={{ width: `${view.passed * 100}%` }} /></div></div></div>
    <PrayerTiles view={view} />
  </div>,
  klasik: ({ view }) => <div className={`body ${view.shape}`}>
    <div className="side"><Clock view={view} /><div className="soft"><Dates view={view} /></div><PrayerList view={view} /></div>
    <div className="right"><div className="hd"><div><Brand view={view} /><Event view={view} /></div><div className="nx"><Next view={view} /></div></div>
      {!view.near && <div className="stage">{view.slide ? <Slide view={view} /> : <Art />}</div>}</div>
  </div>,
}

/** The normal screen without its running text. A full-screen slide hides everything but the clock and the countdown. */
export function TemplateScreen({ template, view }: { template: Template; view: View }) {
  if (view.slide?.fullscreen) return <div className="whole"><Slide view={view} /><div className="over"><div><Clock view={view} /></div><div className="togo"><Next view={view} /></div></div></div>
  const Screen = TEMPLATES[template]
  return <Screen view={view} />
}

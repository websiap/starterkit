/** @jsxImportSource react */
// The slides: which one shows (`useSlides`), and how each type is drawn. Text and lists shrink until they fit their
// template's space, so a full cash book or a long announcement is never cut off.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { longDate, officersOn, PRAYER_NAMES, quoteAt, rupiah, upcomingFriday, upcomingKajian, type ScreenInfo } from '../lib/info'
import { nightFor, openSeats, QURBAN_KINDS, qurbanPage } from '../lib/seasonal'
import { youtubeId, type ScreenSlide } from '../lib/slides'
import { mediaUrl } from './media-cache'

export type InfoContext = { info: ScreenInfo; date: string; weekday: number; qurbanContact: string }
export const AUTO_FRIDAY: ScreenSlide = { id: -1, type: 'friday', mediaId: null, ref: null, title: '', body: '', url: '', durationS: 15, exclusive: false, fullscreen: false, schedule: { from: null, until: null, days: [], start: null, end: null } }
const shortDate = (iso: string) => longDate(iso, false).replace(/ \d{4}$/, '')
/** `optional`: may be left out when the slide does not fit otherwise. */
const Li = ({ k, v, className, optional }: { k: React.ReactNode; v: React.ReactNode; className?: string; optional?: boolean }) => <div className={`row ${className ?? ''}`} data-optional={optional || undefined}><span>{k}</span><b>{v}</b></div>

/** Officers, the cash book, kajian, and quotes, drawn from the snapshot's `info`. */
function InfoSlide({ slide, ctx }: { slide: ScreenSlide; ctx: InfoContext }) {
  const { info, date, weekday } = ctx
  switch (slide.type) {
    case 'quote': {
      const quote = quoteAt(info.quotes, Math.floor(Date.now() / ((slide.durationS ?? 10) * 1000)))
      return quote && <><p className="q">“{quote.text}”</p>{quote.source && <div className="sub">{quote.source}</div>}</>
    }
    case 'finance': {
      const book = info.books.find(b => b.id === slide.ref)
      if (!book) return null
      return <><h2>{book.name}</h2>
        <div className="rows">
          <Li className="nw" k="Saldo awal" v={rupiah(book.opening)} /><Li className="nw" k="Pemasukan" v={rupiah(book.income)} /><Li className="nw" k="Pengeluaran" v={rupiah(book.expense)} />
          <Li className="nw total" k="Saldo" v={rupiah(book.balance)} />
        </div>
        {book.lines.length > 0 && <div className="rows">{book.lines.slice(0, 4).map(line =>
          <Li key={line.id} optional className="nw" k={`${shortDate(line.date)} · ${line.note}`} v={<span className={line.kind === 'in' ? 'in-money' : ''}>{line.kind === 'in' ? '+' : '−'}{rupiah(line.amount).slice(3)}</span>} />)}</div>}
      </>
    }
    case 'kajian': {
      const list = upcomingKajian(info.kajian, date)
      const first = list[0]
      if (list.length === 1 && first.mediaId) return <div className="poster"><img src={mediaUrl(first.mediaId)} alt="" />
        <div><div className="sub">Kajian · {longDate(first.date)}{first.time && `, ${first.time}`}</div><h2>{first.title}</h2>{first.speaker && <div className="sub">{first.speaker}{first.place && ` · ${first.place}`}</div>}</div></div>
      return <><h2>Jadwal kajian</h2><div className="rows">{list.map(k =>
        <Li key={k.id} className="nw" k={<>{k.title}{k.speaker && <> · {k.speaker}</>}</>} v={`${k.date === date ? 'Hari ini' : shortDate(k.date)}${k.time ? `, ${k.time}` : ''}`} />)}</div></>
    }
    case 'officers': {
      const jumat = weekday === 5 ? upcomingFriday(info.friday, date) : null
      const rows = officersOn(info.officers, weekday).filter(o => !(jumat?.date === date && o.prayer === 'dzuhur'))
      return <><h2>Petugas sholat hari ini</h2><div className="rows">
        {jumat?.date === date && <Li k="Jumat" v={[jumat.imam && `Imam ${jumat.imam}`, jumat.muadzin && `Muadzin ${jumat.muadzin}`].filter(Boolean).join(' · ')} />}
        {rows.map(o => <Li key={o.prayer} k={PRAYER_NAMES[o.prayer]} v={[o.imam && `Imam ${o.imam}`, o.muadzin && `Muadzin ${o.muadzin}`].filter(Boolean).join(' · ')} />)}
      </div></>
    }
    case 'friday': {
      const row = upcomingFriday(info.friday, date)
      if (!row) return null
      return <><div className="sub">{row.date === date ? 'Hari ini' : longDate(row.date)}</div><h2>Petugas sholat Jumat</h2><div className="rows">
        {row.khatib && <Li k="Khatib" v={row.khatib} />}{row.imam && <Li k="Imam" v={row.imam} />}{row.muadzin && <Li k="Muadzin" v={row.muadzin} />}
      </div></>
    }
    case 'ramadhan': {
      const night = nightFor(info.nights, date)
      const book = info.books.find(b => b.id === slide.ref)
      const names = night ? [['Imam', night.imam], ['Bilal', night.bilal], ['Kultum', night.kultum], ['Takjil', night.takjil]].filter(([, v]) => v) : []
      return <>
        {night && <><div className="sub">{night.date === date ? 'Malam ini' : longDate(night.date)} · malam ke-{night.night}</div><h2>Tarawih Ramadhan</h2>
          {names.length > 0 && <div className="rows">{names.map(([k, v]) => <Li key={k} k={k} v={v} />)}</div>}</>}
        {book && <div className="rows"><Li k={book.name} v="" /><Li className="nw" optional k="Terkumpul" v={rupiah(book.income)} /><Li className="nw total" k="Saldo" v={rupiah(book.balance)} /></div>}
      </>
    }
    case 'qurban': {
      const animals = qurbanPage(info.qurban, Math.floor(Date.now() / ((slide.durationS ?? 10) * 1000)), slide.fullscreen ? 6 : 3)
      const open = info.qurban.reduce((sum, animal) => sum + openSeats(animal), 0)
      return <><h2>Peserta qurban</h2><div className="rows">{animals.map(animal => {
        const named = animal.shares.filter(share => share.name)
        const free = openSeats(animal)
        return <Li key={animal.id} k={<>{animal.label}{!animal.label.startsWith(QURBAN_KINDS[animal.kind].short) && <small>{QURBAN_KINDS[animal.kind].short}</small>}</>} v={<>
          {named.map(share => `${share.name}${share.paid ? ' ✓' : ''}`).join(', ')}{free > 0 && <span className="in-money">{named.length ? ' · ' : ''}{animal.shares.length > 1 ? `${free} slot tersedia` : 'tersedia'}</span>}</>} />
      })}</div>
        {open > 0 && <div className="sub" data-optional>Masih tersedia {open} slot{ctx.qurbanContact && <> · hubungi {ctx.qurbanContact}</>}</div>}
      </>
    }
    default: return null
  }
}

/** Plays the due slides in turn: images and text for their duration, a video to its end (or its duration). */
export function useSlides(slides: ScreenSlide[]) {
  const [index, setIndex] = useState(0)
  const key = slides.map(slide => slide.id).join(',')
  const slide = slides.length ? slides[index % slides.length] : null
  const next = useCallback(() => setIndex(i => (i + 1) % Math.max(1, slides.length)), [slides.length])
  useEffect(() => { setIndex(0) }, [key])
  useEffect(() => {
    if (!slide || (slide.type === 'video' && slide.durationS === null) || slides.length < 2 && slide.type !== 'video') return
    const timer = setTimeout(next, (slide.durationS ?? 10) * 1000)
    return () => clearTimeout(timer)
  }, [slide, next, slides.length])
  return { slide, alone: slides.length === 1, next }
}

/**
 * Shrinks its content until it fits: to 80%, then without the rows marked optional, then to 60% of
 * the normal size, however large the admin set the text. In a wide, low room
 * (Panggung, a full-screen slide) lists that do not fit at full size take two columns. Measured again only
 * when the text, the room, or the type size changed, since the TV draws every second.
 */
function Fit({ children }: { children: React.ReactNode }) {
  const room = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), measured = useRef('')
  const fit = () => {
    const outer = room.current, inner = box.current
    if (!outer || !inner) return
    const now = `${outer.clientWidth}x${outer.clientHeight} ${getComputedStyle(outer).fontSize} ${inner.textContent}`
    if (now === measured.current) return
    measured.current = now
    const optional = [...inner.querySelectorAll<HTMLElement>('[data-optional]')]
    for (const row of optional) row.style.display = ''
    inner.classList.remove('cols')
    const fits = () => inner.offsetHeight <= outer.clientHeight && inner.scrollWidth <= outer.clientWidth
    const fitsAt = (scale: number) => { inner.style.fontSize = `${scale}em`; return fits() }
    if (fitsAt(1)) return
    if (outer.clientWidth > 2 * outer.clientHeight && window.innerWidth > window.innerHeight) inner.classList.add('cols')
    if ([1, 0.9, 0.8].some(fitsAt)) return
    while (optional.length) { optional.pop()!.style.display = 'none'; if (fits()) return }
    const chosen = Number(getComputedStyle(outer).getPropertyValue('--s')) || 1
    ;[0.7, 0.6, 0.6 / Math.max(1, chosen)].some(fitsAt)
  }
  useLayoutEffect(fit)
  return <div className="in"><div className="room" ref={room}><div className="fit" ref={box} onLoadCapture={() => { measured.current = ''; fit() }}>{children}</div></div></div>
}

export function SlideView({ slide, alone, onEnd, ctx }: { slide: ScreenSlide; alone: boolean; onEnd: () => void; ctx: InfoContext }) {
  const media = slide.mediaId ? mediaUrl(slide.mediaId) : ''
  const draw = () => {
    switch (slide.type) {
      case 'image': return <img className="media" src={media} alt="" />
      case 'video': return <video className="media" src={media} autoPlay muted playsInline loop={alone} onEnded={onEnd} onError={onEnd} />
      case 'text': return <Fit>{slide.title && <h2>{slide.title}</h2>}{slide.body && <p>{slide.body}</p>}</Fit>
      case 'youtube': {
        const id = youtubeId(slide.url)
        return <iframe className="media" title="YouTube" allow="autoplay" src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${id}`} />
      }
      case 'web': return <iframe className="media" title="Halaman web" src={slide.url} sandbox="allow-scripts allow-same-origin" />
      default: return <Fit><InfoSlide slide={slide} ctx={ctx} /></Fit>
    }
  }
  return <div className="slide">{draw()}</div>
}

/** Behind a slide that stands whole between Panggung's panels: a dimmed copy of an image; nothing for a video (a TV box should not play two). */
export const Backdrop = ({ slide }: { slide: ScreenSlide }) => slide.type === 'image' && slide.mediaId ? <img className="dim" src={mediaUrl(slide.mediaId)} alt="" /> : null

/** @jsxImportSource react */
// The template and the palette on Tampilan, chosen by what they look like: each template is a live preview with the
// mosque's own content and the chosen colours.
import { useMemo } from 'react'
import { PALETTES, TEMPLATES, type Template } from '../lib/look'
import { ALWAYS, type ScreenSlide } from '../lib/slides'
import { swatches } from '../tv/palettes'
import { TvFrame, type PreviewContent } from './TvFrame'

type Field = { value: unknown; error?: string; onChange: (value: unknown) => void }
const card = 'relative block cursor-pointer rounded-lg border p-2 transition-colors hover:border-primary/50 has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring'
const SAMPLE: ScreenSlide = { id: -2, type: 'text', mediaId: null, ref: null, title: 'Contoh slide', body: 'Pengumuman, kas, kajian, atau poster masjid tampil di sini.', url: '', durationS: 10, exclusive: false, fullscreen: false, schedule: ALWAYS }
const LIGHT_TYPES = ['image', 'text', 'quote', 'finance', 'kajian', 'officers', 'friday'] // four previews at once: no video or web pages

function TemplateCard({ template, settings, ticker, slides, checked, onChoose }: PreviewContent & { template: (typeof TEMPLATES)[number]; checked: boolean; onChoose: (value: Template) => void }) {
  const own = useMemo(() => settings && { ...settings, 'mizwala.template': template.value }, [settings, template.value])
  return <label className={card}>
    <input type="radio" name="mizwala-template" value={template.value} checked={checked} onChange={() => onChoose(template.value)} className="sr-only" />
    <span className="block aspect-video overflow-hidden rounded bg-black"><TvFrame settings={own} ticker={ticker} slides={slides} title={`Contoh template ${template.label}`} /></span>
    <span className="mt-2 block text-sm font-medium">{template.label}</span>
    <span className="block text-xs text-muted-foreground">{template.description}</span>
  </label>
}

export function TemplateField({ value, error, onChange, settings, ticker, slides }: Field & PreviewContent) {
  const shown = useMemo(() => {
    const light = (slides ?? []).filter(slide => LIGHT_TYPES.includes(slide.type) && !slide.fullscreen)
    return light.length ? light : [SAMPLE]
  }, [slides])
  return <fieldset className="space-y-2"><legend className="text-sm font-medium">Template</legend>
    <p className="text-sm text-muted-foreground">Susunan mendatar atau tegak mengikuti posisi TV.</p>
    <div className="grid gap-3 sm:grid-cols-2">{TEMPLATES.map(template =>
      <TemplateCard key={template.value} template={template} settings={settings} ticker={ticker} slides={shown} checked={value === template.value} onChoose={onChange} />)}</div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </fieldset>
}

export function PaletteField({ value, error, onChange }: Field) {
  const group = (title: string, perPrayer: boolean) => <div className="space-y-2"><p className="text-xs text-muted-foreground">{title}</p>
    <div className="flex flex-wrap gap-2">{PALETTES.filter(palette => palette.perPrayer === perPrayer).map(palette => <label key={palette.value} className={`${card} flex items-center gap-2 px-3 text-sm`}>
      <input type="radio" name="mizwala-palette" value={palette.value} checked={value === palette.value} onChange={() => onChange(palette.value)} className="sr-only" />
      <span className="flex overflow-hidden rounded-full border" aria-hidden="true">{swatches(palette.value).map((colour, i) => <span key={i} className="h-5 w-3" style={{ background: colour }} />)}</span>{palette.label}
    </label>)}</div></div>
  return <fieldset className="space-y-3"><legend className="mb-2 text-sm font-medium">Warna</legend>
    {group('Satu warna', false)}{group('Penuh warna: tiap waktu sholat punya warna sendiri', true)}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
  </fieldset>
}

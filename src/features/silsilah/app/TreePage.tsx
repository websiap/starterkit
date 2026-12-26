/** @jsxImportSource react */
import { toast } from 'sonner'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { ArrowDown, ArrowUp, Maximize2, RotateCcw, SlidersHorizontal, UsersRound, ZoomIn, ZoomOut, SlidersVertical, UserRoundPlus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { getPublicSettings } from '@/ui/site'
import { PageHeader } from '@/ui/page'
import { RequestError, request, type Workspace } from '@/ui/shared'
import { createTranslator } from '../shared/i18n'
import type { RelationshipLanguage } from '../shared/types'
import type { GenerationLimits } from '../shared/types'
import { useAccess, useTree } from './api'
import { DisplaySheet } from './DisplaySheet'
import { OfflineNotice } from './OfflineNotice'
import { useOnline } from './offline'
import { PersonEditor } from './edit/PersonEditor'
import { RelativeDialog } from './edit/RelativeDialog'
import { SelectionPanel } from './SelectionPanel'
import { FamilyExplorer } from './tree/FamilyExplorer'
import { FamilyViewControls } from './tree/FamilyViewControls'
import { FocusPersonPicker } from './tree/FocusPersonPicker'
import { SvgTreeCanvas } from './tree/SvgTreeCanvas'
import type { TreeCanvasHandle } from './tree/canvasTypes'
import { explorerDescriptions, explorerLabels } from './tree/familyExplorers'
import { defaultFamilyFocus, focusedFamily, nextFamilyExpansion, type FamilyFocus } from './tree/focusedFamily'
import { siblingIds } from '../shared/siblings'
import { availableGenerationLevels } from './tree/layout'
import './tree/tree.css'

type Mode = 'focus' | 'full' | 'fan'
const UNLIMITED: GenerationLimits = { ancestors: null, descendants: null }
// Brothers and sisters show from the start: someone who just added one looks for them.
const FOCUS_DEFAULT = { ancestors: 1, descendants: 1, siblings: true }
const TERMINOLOGY_KEY = 'silsilah.terminology'
const t = createTranslator('id')

function storedTerminology(fallback: string): string {
  try { return localStorage.getItem(TERMINOLOGY_KEY) ?? fallback } catch { return fallback }
}

export default function TreePage() {
  const { user } = useOutletContext<Workspace>()
  const { people, relationships, isLoading, error } = useTree()
  const access = useAccess()
  const [params, setParams] = useSearchParams()
  const canvas = useRef<TreeCanvasHandle>(null)

  const defaultTerminology = (getPublicSettings()['silsilah.terminology'] as string | undefined) ?? 'id'
  const [terminology, setTerminology] = useState(() => storedTerminology(defaultTerminology))
  const [displayOpen, setDisplayOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('focus')
  const [focusSettings, setFocusSettings] = useState<Pick<FamilyFocus, 'ancestors' | 'descendants' | 'siblings'>>(FOCUS_DEFAULT)
  const [limits, setLimits] = useState<GenerationLimits>(UNLIMITED)
  const [depthOpen, setDepthOpen] = useState(false)
  const [mePersonId, setMePersonId] = useState<string | null | undefined>(undefined)
  const [editing, setEditing] = useState<string | 'new'>()
  const [relativeOf, setRelativeOf] = useState<string>()

  const me = mePersonId === undefined ? access.data?.me.personId ?? null : mePersonId
  const online = useOnline()
  const canEdit = (access.data?.me.canEdit ?? false) && online
  const language = terminology as RelationshipLanguage

  async function claimMe(personId: string) {
    try {
      await request(`/api/silsilah/access/${user.id}`, 'PATCH', { personId })
      setMePersonId(personId)
      toast.success('Ditandai sebagai Anda.')
    } catch (error) {
      toast.error(error instanceof RequestError ? error.message : 'Gagal menyimpan. Coba lagi.')
    }
  }

  // The selected person lives in the URL (`?orang=`), so a link, the palette, and a profile can open the tree on someone.
  const requested = params.get('orang')
  const selected = people.find((person) => person.id === requested) ?? undefined
  const select = (id: string | undefined) => setParams((current) => {
    const next = new URLSearchParams(current)
    if (id) next.set('orang', id); else next.delete('orang')
    return next
  }, { replace: true })

  // Open on the account's own person when nothing is selected yet.
  useEffect(() => {
    if (!requested && me && people.some((person) => person.id === me)) select(me)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, people.length])

  const focusId = selected?.id ?? defaultFamilyFocus(people, relationships)
  const familyFocus = useMemo<FamilyFocus | undefined>(
    () => (mode === 'focus' && focusId ? { personId: focusId, ...focusSettings } : undefined),
    [mode, focusId, focusSettings],
  )
  const focusedCount = useMemo(() => focusedFamily(people, relationships, familyFocus).people.length, [people, relationships, familyFocus])
  const hasSiblings = useMemo(() => Boolean(focusId && siblingIds(relationships, focusId).size), [relationships, focusId])
  const expansions = useMemo(() => familyFocus
    ? { ancestors: nextFamilyExpansion(people, relationships, familyFocus, 'ancestors'), descendants: nextFamilyExpansion(people, relationships, familyFocus, 'descendants') }
    : {}, [people, relationships, familyFocus])
  const levels = useMemo(() => availableGenerationLevels(people, relationships, selected?.id), [people, relationships, selected?.id])

  const choose = (id: string) => {
    setDepthOpen(false)
    select(id)
    if (mode === 'full') requestAnimationFrame(() => canvas.current?.focusPerson(id))
  }
  const addRelative = (id: string) => { select(id); setRelativeOf(id) }
  const edit = (id: string) => setEditing(id)

  if (isLoading || access.isLoading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-[60vh] w-full" /></div>
  if (error) return <p className="text-sm text-destructive" role="alert">{error.message}</p>

  const title = (getPublicSettings()['silsilah.title'] as string | undefined) ?? 'Silsilah Keluarga'
  const modeLabel = mode === 'fan' ? t(explorerLabels.fan) : mode === 'focus' ? t('focusedFamily') : t('fullTree')
  const shortLabel = mode === 'fan' ? t(explorerLabels.fan) : mode === 'focus' ? t('focusViewShort') : t('fullViewShort')
  const empty = people.length === 0

  const limitOptions = (maximum: number) => [
    <option key="all" value="all">{t('allGenerations')}</option>,
    <option key={0} value={0}>{t('zeroGenerations')}</option>,
    ...Array.from({ length: maximum }, (_, index) => <option key={index + 1} value={index + 1}>{index === 0 ? t('oneGeneration') : t('generations', { count: index + 1 })}</option>),
  ]
  const setLimit = (kind: keyof GenerationLimits, value: string) => setLimits((current) => ({ ...current, [kind]: value === 'all' ? null : Number(value) }))

  // The page is as high as the screen and the sheet takes what the header leaves. Around it: the shell's top bar and
  // padding, and below, on a phone, 1rem and the bottom bar (3.5rem). The negative margin gives back the rest of the
  // shell's bottom padding, so nothing scrolls behind the sheet. A grid, not a flex column: there Chromium takes the
  // height of the frame as 0 in the menus' cqh.
  return <div className="-mb-10 grid min-h-[calc(100svh-9.25rem-env(safe-area-inset-bottom))] grid-cols-1 grid-rows-[auto_1fr] gap-4 md:mb-0 md:min-h-[calc(100svh-8.5rem)]">
    <div className="space-y-4">
      <OfflineNotice />
      <PageHeader title={title} description={`${people.length} orang · ${relationships.length} hubungan`}
        actions={<>
          {canEdit ? <Button onClick={() => setEditing('new')}><UserRoundPlus />Tambah orang</Button> : null}
          <Button onClick={() => setDisplayOpen(true)} variant="outline"><SlidersVertical />Tampilan</Button>
        </>} />
    </div>

    <div className="silsilah-tree canvas-frame min-h-[420px] overflow-hidden rounded-xl border">
      <div className={`canvas-chart-layer${mode === 'fan' && !empty ? ' is-hidden' : ''}`} aria-hidden={mode === 'fan' && !empty} inert={mode === 'fan' && !empty}>
        <SvgTreeCanvas
          actionsVisible
          emptyContent={empty ? <div className="m-auto max-w-xs rounded-xl border bg-white p-6 text-center shadow-sm">
            <UsersRound aria-hidden="true" className="mx-auto mb-2 size-8 text-stone-500" />
            <p className="font-semibold">Belum ada orang di silsilah ini.</p>
            <p className="mt-1 text-sm text-stone-600">{canEdit ? 'Tambahkan orang pertama untuk memulai.' : 'Minta admin memberi Anda hak menyunting.'}</p>
            {canEdit ? <Button className="pointer-events-auto mt-3" onClick={() => setEditing('new')}><UserRoundPlus />Tambah orang pertama</Button> : null}
          </div> : undefined}
          familyFocus={familyFocus}
          generationLimits={limits}
          language="id"
          onAddRelative={addRelative}
          onCanvasInteract={() => setDepthOpen(false)}
          onDeselectPerson={() => select(undefined)}
          onEditPerson={edit}
          onSelectPerson={choose}
          onViewportChange={() => undefined}
          people={people}
          readOnly={!canEdit}
          ref={canvas}
          relationshipLanguage={language}
          relationships={relationships}
          selectedPersonId={selected?.id}
          t={t}
          treeTitle={title}
        />
      </div>
      {mode === 'fan' && !empty ? <FamilyExplorer actionsVisible initialPersonId={focusId} language="id" mode="fan" onAdd={addRelative} onBackToTree={() => setMode('focus')}
        onEdit={edit} onInteract={() => setDepthOpen(false)} onSelect={(id) => select(selected?.id === id ? undefined : id)} people={people} relationships={relationships} selectedPersonId={selected?.id} t={t} /> : null}

      {mode !== 'fan' && !empty ? <div className="canvas-controls" aria-label={t('canvasControls')} role="toolbar">
        {mode === 'full' ? <div className="tree-menu-wrap">
          <button aria-expanded={depthOpen && Boolean(selected)} aria-label={t('branchDepth')} className="icon-button" disabled={!selected} onClick={() => setDepthOpen((open) => !open)} type="button"><SlidersHorizontal aria-hidden="true" size={18} /></button>
          {depthOpen && selected ? <div className="generation-popover">
            <strong>{t('branchDepth')}</strong>
            <label>{t('ancestors')}<select onChange={(event) => setLimit('ancestors', event.target.value)} value={limits.ancestors ?? 'all'}>{limitOptions(levels.ancestors)}</select></label>
            <label>{t('descendants')}<select onChange={(event) => setLimit('descendants', event.target.value)} value={limits.descendants ?? 'all'}>{limitOptions(levels.descendants)}</select></label>
          </div> : null}
        </div> : null}
        <button aria-label={t('zoomIn')} className="icon-button" onClick={() => canvas.current?.zoomIn()} type="button"><ZoomIn aria-hidden="true" size={18} /></button>
        <button aria-label={t('zoomOut')} className="icon-button" onClick={() => canvas.current?.zoomOut()} type="button"><ZoomOut aria-hidden="true" size={18} /></button>
        <button aria-label={t('fitTree')} className="icon-button" disabled={empty} onClick={() => canvas.current?.fitAll()} type="button"><Maximize2 aria-hidden="true" size={18} /></button>
      </div> : null}

      <div className="canvas-view-tools">
        <FamilyViewControls key="view" label={t('familyView')} mode={modeLabel} shortMode={shortLabel} personName={mode === 'focus' ? people.find((person) => person.id === focusId)?.displayName : undefined}>
          <div className="family-view-switch" role="group" aria-label={t('familyView')}>
            <button data-view-option type="button" aria-label={t('focusedFamily')} aria-pressed={mode === 'focus'} onClick={() => { setMode('focus'); setLimits(UNLIMITED) }}>{t('focusViewShort')}</button>
            <button data-view-option type="button" aria-label={t('fullTree')} aria-pressed={mode === 'full'} onClick={() => { setMode('full'); setLimits(UNLIMITED) }}>{t('fullViewShort')}</button>
            <button data-view-option type="button" title={t(explorerDescriptions.fan)} aria-pressed={mode === 'fan'} onClick={() => { setMode('fan'); setDepthOpen(false) }}>{t(explorerLabels.fan)}</button>
          </div>
          {empty ? <p className="family-view-empty">{t('familyViewEmpty')}</p> : null}
          {mode === 'fan' && !empty ? <p className="family-view-empty">{t(explorerDescriptions.fan)}</p> : null}
          {familyFocus ? <>
            <FocusPersonPicker people={people} personId={focusId} onSelect={choose} t={t} />
            <p className="family-view-count">{t('familyViewCount', { shown: focusedCount, total: people.length })}</p>
            <label className="family-siblings-toggle">
              <input type="checkbox" checked={Boolean(familyFocus.siblings)} disabled={!hasSiblings && !familyFocus.siblings}
                onChange={(event) => setFocusSettings({ ...focusSettings, siblings: event.target.checked })} />
              <span><strong>{t('showSiblings')}</strong><small>{t(hasSiblings ? 'sharedParentSiblings' : 'noSharedParentSiblings')}</small></span>
            </label>
            <div className="family-expand-controls">
              <button type="button" disabled={!expansions.ancestors} onClick={() => expansions.ancestors && setFocusSettings(expansions.ancestors)}><ArrowUp aria-hidden="true" size={14} />{t('showMoreAncestors')}</button>
              <button type="button" disabled={!expansions.descendants} onClick={() => expansions.descendants && setFocusSettings(expansions.descendants)}><ArrowDown aria-hidden="true" size={14} />{t('showMoreDescendants')}</button>
              {focusSettings.ancestors > 1 || focusSettings.descendants > 1 || !focusSettings.siblings ? <button className="family-view-reset" type="button" aria-label={t('resetFamilyView')} title={t('resetFamilyView')} onClick={() => setFocusSettings(FOCUS_DEFAULT)}><RotateCcw aria-hidden="true" size={14} /></button> : null}
            </div>
          </> : null}
        </FamilyViewControls>
      </div>

      {selected && mode !== 'fan' ? <SelectionPanel canEdit={canEdit} language={language} onAddRelative={addRelative} onClose={() => select(undefined)} onEdit={edit} onSelect={choose}
        people={people} person={selected} relationships={relationships} t={t} viewerId={me ?? undefined}
        onClaimMe={me || !access.data || !online ? undefined : () => void claimMe(selected.id)} /> : null}
    </div>

    <PersonEditor onDeleted={() => select(undefined)} onOpenChange={(open) => { if (!open) setEditing(undefined) }} onSaved={(id) => { select(id); setTimeout(() => canvas.current?.focusPerson(id), 300) }} open={Boolean(editing)} personId={editing === 'new' ? undefined : editing} />
    {relativeOf && people.find((person) => person.id === relativeOf) ? <RelativeDialog onOpenChange={(open) => { if (!open) setRelativeOf(undefined) }} onSaved={(id) => setTimeout(() => canvas.current?.focusPerson(id), 300)} people={people} relationships={relationships} target={people.find((person) => person.id === relativeOf)!} /> : null}

    <DisplaySheet mePersonId={me} onMeChanged={setMePersonId} onOpenChange={setDisplayOpen} onTerminology={(value) => { setTerminology(value); try { localStorage.setItem(TERMINOLOGY_KEY, value) } catch { /* private mode */ } }}
      open={displayOpen} people={people} t={t} terminology={terminology} userId={user.id} />
  </div>
}

/** @jsxImportSource react */
// One settings section as a card, built from its declaration with the starter's SettingField (the same fields as
// /admin/settings, which edits the same values). Pattern: SectionCard in src/features/settings/admin/Settings.tsx,
// without its sections' special cases; it is not exported, so the core is repeated here.
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { validateSetting, type SecretState, type SettingState, type SettingsMap } from '@/features/settings/contract'
import { SettingField } from '@/features/settings/admin/SettingField'
import { registry } from '@/features/settings/registry'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { RequestError, queryClient, request, useUnsaved } from '@/ui/shared'
import { updatePublicSettings } from '@/ui/site'

const ENDPOINT = '/api/admin/settings'
type Listing = { settings: SettingsMap }
type Key = keyof typeof registry.settings
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isSecret = (state: SettingsMap[string]): state is SecretState => 'secret' in state

/** A setting drawn by the page itself instead of the starter's field. */
export type CustomField = (field: { value: unknown; error?: string; onChange: (value: unknown) => void }) => React.ReactNode

/** `fields`: settings with a control of their own, by key. `onValues` gets every non-secret setting as it would be after saving (unsaved edits included), for a live preview. */
export default function SectionForm({ sectionId, footer, fields, onValues }: { sectionId: string; footer?: React.ReactNode; fields?: Record<string, CustomField>; onValues?: (values: Record<string, unknown>) => void }) {
  const { data, error } = useQuery<Listing>({ queryKey: [ENDPOINT] })
  const section = registry.sections.find(item => item.id === sectionId)!
  const [edits, setEdits] = useState<Record<string, unknown>>({})
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const dirty = Object.keys(edits).length > 0
  useUnsaved(dirty, busy)

  useEffect(() => {
    if (!onValues || !data) return
    const values: Record<string, unknown> = {}
    for (const [key, state] of Object.entries(data.settings)) if (!isSecret(state)) values[key] = state.value
    for (const [key, value] of Object.entries(edits)) values[key] = value === null ? registry.settings[key as Key]!.default : value
    onValues(values)
  }, [data, edits, onValues])

  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>
  if (!data) return <p role="status" className="text-sm text-muted-foreground">Memuat pengaturan…</p>
  const settings = data.settings
  const valueOf = (key: string) => { const state = settings[key]; return key in edits ? (edits[key] === null ? registry.settings[key as Key]!.default : edits[key]) : state && !isSecret(state) ? state.value : undefined }
  const off = section.toggle ? valueOf(section.toggle) !== true : false
  const keys = section.keys.filter(key => key in settings && (!off || key === section.toggle))

  function setEdit(key: string, value: unknown) {
    setEdits(previous => { const next = { ...previous }; if (value === undefined) delete next[key]; else next[key] = value; return next })
    setServerErrors(previous => { const next = { ...previous }; delete next[key]; return next })
  }
  function errorOf(key: string) {
    if (serverErrors[key]) return serverErrors[key]
    if (!(key in edits) || edits[key] === null) return undefined
    const checked = validateSetting(registry.settings[key as Key]!, edits[key])
    return checked.ok ? undefined : checked.error
  }
  const invalid = Object.keys(edits).some(key => errorOf(key))

  async function save() {
    const changes: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(edits)) {
      const checked = value === null ? null : validateSetting(registry.settings[key as Key]!, value)
      changes[key] = checked === null ? null : checked.ok ? checked.value : value
    }
    setBusy(true); setServerErrors({})
    try {
      const result = await request<Listing>(`${ENDPOINT}/${section.id}`, 'PUT', { changes })
      queryClient.setQueryData<Listing>([ENDPOINT], old => old && { settings: { ...old.settings, ...result.settings } })
      const publicValues: Record<string, unknown> = {}
      for (const key of Object.keys(changes)) {
        const definition = registry.settings[key as Key]!, state = result.settings[key]
        if (definition.type !== 'secret' && definition.public && state && !isSecret(state)) publicValues[key] = state.value
      }
      updatePublicSettings(publicValues)
      setEdits({})
      toast.success(`${section.title} tersimpan. TV yang online berubah dalam beberapa detik.`)
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 422) {
        setServerErrors((failure.data as { errors?: Record<string, string> }).errors ?? {})
        toast.error('Periksa isian yang bertanda.')
      } else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan pengaturan.')
    } finally { setBusy(false) }
  }

  return <Card>
    <CardHeader><CardTitle>{section.title}</CardTitle>{section.description && <CardDescription>{section.description}</CardDescription>}</CardHeader>
    {/* Two columns by the width of the card, not of the screen: beside a preview the card is half the page. */}
    <CardContent className="@container"><div className="grid gap-6 @2xl:grid-cols-2">
      {keys.map(key => {
        const definition = registry.settings[key as Key]!
        const state = settings[key]!
        if (definition.type === 'secret' || isSecret(state)) return null
        const edited = key in edits
        const pendingReset = edits[key] === null
        const value = pendingReset ? definition.default : edited ? edits[key] : state.value
        const isDefault = edited ? pendingReset || same(edits[key], definition.default) : state.isDefault
        const onChange = (next: unknown) => setEdit(key, same(next, state.value) ? undefined : next)
        const custom = fields?.[key]
        if (custom) return <div key={key} className="@2xl:col-span-2">{custom({ value, error: errorOf(key), onChange })}</div>
        return <SettingField key={key} id={`setting-${key.replace('.', '-')}`} definition={definition} state={state as SettingState} value={value} isDefault={isDefault} edited={edited} error={errorOf(key)}
          onChange={onChange}
          onReset={() => setEdit(key, state.isDefault ? undefined : null)} />
      })}
    </div></CardContent>
    <CardFooter className="flex-wrap justify-between gap-2">
      <div>{footer}</div>
      <div className="flex gap-2">
        {dirty && <Button type="button" variant="outline" disabled={busy} onClick={() => { setEdits({}); setServerErrors({}) }}>Batalkan</Button>}
        <Button type="button" disabled={!dirty || busy || invalid} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
      </div>
    </CardFooter>
  </Card>
}

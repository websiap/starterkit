/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SecretField, SettingField } from '@/features/settings/admin/SettingField'
import { validateSetting, type SecretState, type SettingState, type SettingsMap } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { RequestError, request } from '@/ui/shared'

// One settings section of a plugin (backup storage, alerts, PageSpeed), edited in a dialog on the page that uses it, so the
// admin does not leave for Pengaturan (a page of the other area, which is another bundle). It saves through the same
// endpoint as Pengaturan, so both places show the same values.

const SETTINGS = '/api/admin/settings'
type Listing = { settings: SettingsMap }
/** key → new value, or `null` to go back to the default (a secret: to delete it). */
type Edits = Record<string, unknown>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isSecret = (state: SettingsMap[string]): state is SecretState => 'secret' in state
const definitionOf = (key: string) => registry.settings[key as keyof typeof registry.settings]!

type Props = {
  /** The id of the section in a plugin's `settings.ts`. */
  section: string
  title: string
  description: string
  /** Query keys of the page's own data, refetched after a save. */
  refresh: string[]
  onClose: () => void
  onDone: (message: string) => void
}

export function SettingsDialog({ section, title, description, refresh, onClose, onDone }: Props) {
  const queryClient = useQueryClient()
  const { data, error: loadError } = useQuery<Listing>({ queryKey: [SETTINGS] })
  const [edits, setEdits] = useState<Edits>({})
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const keys = registry.sections.find(entry => entry.id === section)?.keys ?? []

  function setEdit(key: string, value: unknown) {
    setEdits(old => {
      const next = { ...old }
      if (value === undefined) delete next[key]; else next[key] = value
      return next
    })
    setServerErrors(old => { const next = { ...old }; delete next[key]; return next })
  }
  /** The server's error for a field until it changes, else what validation says about the pending edit. */
  function errorOf(key: string): string | undefined {
    if (serverErrors[key]) return serverErrors[key]
    if (!(key in edits) || edits[key] === null) return undefined
    const checked = validateSetting(definitionOf(key), edits[key])
    return checked.ok ? undefined : checked.error
  }
  const dirty = Object.keys(edits).length > 0
  const invalid = Object.keys(edits).some(errorOf)

  return <FormDialog title={title} description={description} submit="Simpan" busyLabel="Menyimpan…" onClose={onClose}
    canSubmit={!!data && dirty && !invalid}
    onSubmit={async () => {
      const changes: Edits = {}
      for (const [key, value] of Object.entries(edits)) {
        const checked = value === null ? null : validateSetting(definitionOf(key), value)
        changes[key] = checked === null ? null : checked.ok ? checked.value : value
      }
      setServerErrors({})
      try {
        const result = await request<Listing>(`${SETTINGS}/${section}`, 'PUT', { changes })
        queryClient.setQueryData<Listing>([SETTINGS], old => old && { settings: { ...old.settings, ...result.settings } })
        for (const key of refresh) void queryClient.invalidateQueries({ queryKey: [key] })
        onDone(`${title} tersimpan.`)
      } catch (cause) {
        if (cause instanceof RequestError && cause.status === 422) {
          setServerErrors((cause.data as { errors?: Record<string, string> }).errors ?? {})
          throw new Error('Periksa isian yang bertanda.')
        }
        throw cause
      }
    }}>
    {/* The starter's dialog does not scroll; the fields do, so the buttons stay in view on a short screen. */}
    <div className="-mx-1 grid max-h-[55dvh] gap-6 overflow-y-auto px-1">
    {loadError && <p role="alert" className="text-sm text-destructive">{loadError.message}</p>}
    {!data && !loadError && <p role="status" className="text-sm text-muted-foreground">Memuat…</p>}
    {data && keys.map(key => {
      const definition = definitionOf(key)
      const state = data.settings[key]
      if (!state) return null
      const id = `setting-${key.replace('.', '-')}`
      if (definition.type === 'secret') {
        return isSecret(state)
          ? <SecretField key={key} id={id} definition={definition} state={state} edit={edits[key] as string | null | undefined} error={errorOf(key)} onChange={edit => setEdit(key, edit)} />
          : null
      }
      if (isSecret(state)) return null
      const edited = key in edits
      const reset = edits[key] === null
      return <SettingField key={key} id={id} definition={definition} state={state as SettingState}
        value={reset ? definition.default : edited ? edits[key] : state.value}
        isDefault={edited ? reset || same(edits[key], definition.default) : state.isDefault} edited={edited} error={errorOf(key)}
        onChange={next => setEdit(key, same(next, state.value) ? undefined : next)}
        onReset={() => setEdit(key, state.isDefault ? undefined : null)} />
    })}
    </div>
  </FormDialog>
}

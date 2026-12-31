/** @jsxImportSource react */
import { useCallback, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { validateSetting, type SecretState, type SettingState, type SettingsMap } from '@/features/settings/contract'
import { registry, type RegisteredSection } from '@/features/settings/registry'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/ui/components/card'
import { Skeleton } from '@/ui/components/skeleton'
import { RequestError, queryClient, request, useUnsaved } from '@/ui/shared'
import { updatePublicSettings, usePublicSettings } from '@/ui/site'
import { SecretField, SettingField } from './SettingField'
import GoogleGuide from '@/features/auth/admin/GoogleGuide'
import { OwnPasswordField } from '@/features/auth/admin/OwnPassword'
import { NewGoogleMembers } from '@/features/auth/admin/NewGoogleMembers'
import McpGuide from '@/features/mcp/admin/McpGuide'
import MailTest from '@/features/mail/admin/MailTest'
import { roleLabel } from '@/app.config'
import { t } from '@/locale'

const ENDPOINT = '/api/admin/settings'
type Listing = { settings: SettingsMap }
/** Unsaved changes of one section: key → new value, or `null` to reset to the default (for a secret: delete it). */
type Edits = Record<string, unknown>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isSecret = (state: SettingsMap[string]): state is SecretState => 'secret' in state

function SectionCard({ section, settings, onStatus }: {
  section: RegisteredSection
  settings: SettingsMap
  onStatus: (id: string, status: { dirty: boolean; busy: boolean }) => void
}) {
  const [edits, setEdits] = useState<Edits>({})
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [ownPassword, setOwnPassword] = useState('')
  const dirty = Object.keys(edits).length > 0
  // The section's on/off setting (when the page shows it), counting an unsaved edit. While off, only it is shown.
  const toggle = section.toggle && section.toggle in settings ? section.toggle : null
  const toggleState = toggle ? settings[toggle] : undefined
  const toggleValue = !toggle ? true : edits[toggle] === null ? registry.settings[toggle as keyof typeof registry.settings]!.default
    : toggle in edits ? edits[toggle] : toggleState && !isSecret(toggleState) ? toggleState.value : false
  const off = toggleValue !== true
  const keys = section.keys.filter((key) => key in settings && (!off || key === toggle))
  // Not from `settings`: a project may hide the setting, and signup is then closed too.
  const signupClosed = usePublicSettings()['auth.publicSignup'] === false
  const loginMode = settings['auth.loginMode']
  const googleOnly = (loginMode && !isSecret(loginMode) && loginMode.value === 'google-only') || edits['auth.loginMode'] === 'google-only'

  // Turning this off asks for the admin's own password (saveSettings in ../server.ts).
  const confirm = settings['auth.confirmAdminChanges'], confirmEdit = edits['auth.confirmAdminChanges']
  const asksPassword = confirmEdit !== undefined && !!confirm && !isSecret(confirm) && confirm.value === true
    && (confirmEdit ?? registry.settings['auth.confirmAdminChanges'].default) === false
  useEffect(() => { if (!asksPassword) setOwnPassword('') }, [asksPassword])

  useEffect(() => { onStatus(section.id, { dirty, busy }) }, [section.id, dirty, busy, onStatus])
  useEffect(() => () => onStatus(section.id, { dirty: false, busy: false }), [section.id, onStatus])

  function setEdit(key: string, value: unknown) {
    setEdits((previous) => {
      const next = { ...previous }
      if (value === undefined) delete next[key]; else next[key] = value
      return next
    })
    setServerErrors((previous) => { const next = { ...previous }; delete next[key]; return next })
  }

  /** The error to show under a field: the server's (until the field changes), else what validation says about the pending edit. */
  function errorOf(key: string): string | undefined {
    if (serverErrors[key]) return serverErrors[key]
    const definition = registry.settings[key as keyof typeof registry.settings]!
    if (!(key in edits) || edits[key] === null) return undefined
    const checked = validateSetting(definition, edits[key])
    return checked.ok ? undefined : checked.error
  }
  const invalid = Object.keys(edits).some((key) => errorOf(key))

  async function save() {
    const changes: Edits = {}
    for (const [key, value] of Object.entries(edits)) {
      const checked = value === null ? null : validateSetting(registry.settings[key as keyof typeof registry.settings]!, value)
      changes[key] = checked === null ? null : checked.ok ? checked.value : value
    }
    setBusy(true); setServerErrors({})
    try {
      const result = await request<Listing>(`${ENDPOINT}/${section.id}`, 'PUT', { changes, ...(asksPassword ? { current_password: ownPassword } : {}) })
      queryClient.setQueryData<Listing>([ENDPOINT], (old) => old && { settings: { ...old.settings, ...result.settings } })
      // Public values (the site title, for one) show in the open page at once.
      const publicValues: Record<string, unknown> = {}
      for (const key of Object.keys(changes)) {
        const definition = registry.settings[key as keyof typeof registry.settings]!
        const state = result.settings[key]
        if (definition.type !== 'secret' && definition.public && state && !isSecret(state)) publicValues[key] = state.value
      }
      updatePublicSettings(publicValues)
      setEdits({})
      toast.success(t('{title} tersimpan.', { title: section.title }))
    } catch (error) {
      if (error instanceof RequestError && error.status === 422) {
        setServerErrors((error.data as { errors?: Record<string, string> }).errors ?? {})
        toast.error(t('Periksa isian yang bertanda.'))
      } else toast.error(error instanceof Error ? error.message : t('Gagal menyimpan pengaturan.'))
    } finally { setBusy(false) }
  }

  return <Card>
    <CardHeader><CardTitle>{section.title}</CardTitle>{section.description && <CardDescription>{section.description}</CardDescription>}</CardHeader>
    {section.id === 'auth' && googleOnly && <CardContent><Alert role="status"><AlertDescription>{t('Dalam mode Google saja, {member} yang hanya memiliki kata sandi kehilangan akses login dan semua sesi {member} berakhir saat mode diaktifkan. Akun tidak otomatis ditautkan ke Google. Konfigurasikan, aktifkan, dan simpan Login Google terlebih dahulu sebelum menyimpan mode ini. Login dengan kata sandi tetap tersedia hanya untuk {admin}.', { member: roleLabel('member'), admin: roleLabel('admin') })}</AlertDescription></Alert></CardContent>}
    {section.id === 'auth-google' && !off && <CardContent className="grid gap-4"><GoogleGuide />{signupClosed && <Alert role="status"><AlertDescription><p>{t('Hanya orang yang sudah punya akun yang bisa masuk dengan Google.')}</p><NewGoogleMembers /></AlertDescription></Alert>}</CardContent>}
    {section.id === 'mcp' && <CardContent className="empty:hidden"><McpGuide settings={settings} off={off} baseUrlEdit={edits['mcp.baseUrl']}
      onUseBaseUrl={(url) => { const state = settings['mcp.baseUrl']; setEdit('mcp.baseUrl', state && !isSecret(state) && same(url, state.value) ? undefined : url) }} /></CardContent>}
    <CardContent className="space-y-6">
      {keys.map((key) => {
        const definition = registry.settings[key as keyof typeof registry.settings]!
        const state = settings[key]!
        const id = `setting-${key.replace('.', '-')}`
        if (definition.type === 'secret' && isSecret(state)) {
          const clearedBy = (definition.clearOn ?? []).filter((other) => other in edits).map((other) => registry.settings[other as keyof typeof registry.settings]!.label)
          return <SecretField key={key} id={id} definition={definition} state={state} edit={edits[key] as string | null | undefined} error={errorOf(key)} clearedBy={clearedBy} onChange={(edit) => setEdit(key, edit)} />
        }
        if (definition.type === 'secret' || isSecret(state)) return null
        const edited = key in edits
        const pendingReset = edits[key] === null
        const value = pendingReset ? definition.default : edited ? edits[key] : state.value
        const isDefault = edited ? pendingReset || same(edits[key], definition.default) : state.isDefault
        return <SettingField key={key} id={id} definition={definition} state={state as SettingState} value={value} isDefault={isDefault} edited={edited} error={errorOf(key)}
          onChange={(next) => setEdit(key, same(next, state.value) ? undefined : next)}
          onReset={() => setEdit(key, state.isDefault ? undefined : null)} />
      })}
      {asksPassword && <OwnPasswordField value={ownPassword} onChange={(event) => setOwnPassword(event.target.value)} />}
      {section.id === 'mail' && !off && <MailTest dirty={dirty} />}
    </CardContent>
    <CardFooter className="justify-end gap-2">
      {dirty && <Button type="button" variant="outline" disabled={busy} onClick={() => { setEdits({}); setServerErrors({}) }}>{t('Batalkan')}</Button>}
      <Button type="button" disabled={!dirty || busy || invalid || (asksPassword && !ownPassword)} onClick={save}>{busy ? t('Menyimpan…') : t('Simpan')}</Button>
    </CardFooter>
  </Card>
}

export default function Settings() {
  const { data, error } = useQuery<Listing>({ queryKey: [ENDPOINT] })
  const [status, setStatus] = useState<Record<string, { dirty: boolean; busy: boolean }>>({})
  const onStatus = useCallback((id: string, next: { dirty: boolean; busy: boolean }) =>
    setStatus((previous) => previous[id]?.dirty === next.dirty && previous[id]?.busy === next.busy ? previous : { ...previous, [id]: next }), [])
  useUnsaved(Object.values(status).some((entry) => entry.dirty), Object.values(status).some((entry) => entry.busy))

  const sections = data ? registry.sections.filter((section) => section.keys.some((key) => key in data.settings)) : []
  return <div className="max-w-3xl space-y-6">
    <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">{t('Pengaturan')}</h1><p className="text-sm text-muted-foreground">{t('Ubah pengaturan aplikasi. Setiap bagian disimpan sendiri-sendiri.')}</p></div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="space-y-4"><Skeleton className="h-40 w-full" /><Skeleton className="h-40 w-full" /></div>}
    {sections.map((section) => <SectionCard key={section.id} section={section} settings={data!.settings} onStatus={onStatus} />)}
    {data && !sections.length && <p className="text-sm text-muted-foreground">{t('Belum ada pengaturan.')}</p>}
  </div>
}

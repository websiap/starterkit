/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Check, Clock, Copy, Download, ExternalLink, History, KeyRound, Play, Plus, Save, Search, Terminal, Trash2, Zap } from 'lucide-react'
import { toast } from 'sonner'
import type { AppFieldDef, AppMeta, AppOperationMeta, Connection, FlowDetail, Step, StepType } from '@/features/flowkit/contract'
import { buildFlowExport } from '@/features/flowkit/templates'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { PageHeader } from '@/ui/page'
import { request, useUnsaved } from '@/ui/shared'
import {
  FilterRulesEditor,
  KeyValueEditor,
  normalizeFilterRules,
  normalizeKeyValue,
  serializeFilterRules,
  serializeKeyValue,
  summarizeStep,
  type FilterRuleItem,
  type KeyValuePair,
} from './StepFields'

/** Flatten sample output JSON from prior steps into clickable `{{path}}` variable suggestions. */
function collectVariablePaths(steps: Step[], currentPosition: number): string[] {
  const paths: string[] = []
  const walk = (prefix: string, val: unknown, depth: number) => {
    if (paths.length >= 24 || depth > 3) return
    if (val === null || val === undefined || typeof val !== 'object') {
      paths.push(`{{${prefix}}}`)
      return
    }
    if (Array.isArray(val)) {
      if (val.length > 0) walk(`${prefix}[0]`, val[0], depth + 1)
      else paths.push(`{{${prefix}}}`)
      return
    }
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (paths.length >= 24) break
      const next = /^[a-zA-Z0-9_]+$/.test(k) ? `${prefix}.${k}` : `${prefix}["${k}"]`
      if (v !== null && typeof v === 'object' && depth < 3) walk(next, v, depth + 1)
      else paths.push(`{{${next}}}`)
    }
  }

  for (const s of steps) {
    if (s.position >= currentPosition || s.last_test === null) continue
    const root = s.position === 0 ? 'trigger' : `step${s.position}`
    walk(root, s.last_test, 0)
  }
  return paths
}

function defaultParamsFor(op: AppOperationMeta): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of op.fields) {
    if (field.defaultValue !== undefined) out[field.key] = field.defaultValue
  }
  return out
}

export default function FlowEditorPage() {
  const { id } = useParams()
  const flowUrl = `/api/flowkit/flows/${id}`

  const { data: flowData, isLoading, error } = useQuery<{ flow: FlowDetail }>({ queryKey: [flowUrl], enabled: Boolean(id) })
  const { data: catalogData } = useQuery<{ apps: AppMeta[] }>({ queryKey: ['/api/flowkit/catalog'] })
  const { data: connData } = useQuery<{ connections: Connection[] }>({ queryKey: ['/api/flowkit/connections'] })

  const flow = flowData?.flow
  const apps = catalogData?.apps ?? []
  const connections = connData?.connections ?? []

  const [flowName, setFlowName] = useState('')
  const [selectedStepId, setSelectedStepId] = useState<number | null>(null)
  const [stepName, setStepName] = useState('')
  const [stepConnId, setStepConnId] = useState<string>('none')
  const [draftParams, setDraftParams] = useState<Record<string, unknown>>({})
  const [jsonDrafts, setJsonDrafts] = useState<Record<string, string>>({})
  const [kvDrafts, setKvDrafts] = useState<Record<string, KeyValuePair[]>>({})
  const [filterDrafts, setFilterDrafts] = useState<Record<string, FilterRuleItem[]>>({})
  const [focusedSlot, setFocusedSlot] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [sampleWebhookBody, setSampleWebhookBody] = useState('{\n  "order_id": "ORD-101",\n  "status": "paid",\n  "amount": 150000\n}')
  const [showCurl, setShowCurl] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [pickerType, setPickerType] = useState<StepType | null>(null)
  const [pickerSearch, setPickerSearch] = useState('')
  const [secretDialogOpen, setSecretDialogOpen] = useState(false)
  const [newHookSecret, setNewHookSecret] = useState('')
  const [removingStep, setRemovingStep] = useState<Step | null>(null)

  useUnsaved(dirty, saving)

  useEffect(() => {
    if (flow) {
      setFlowName(flow.name)
      setSelectedStepId(prev => (prev !== null ? prev : (flow.steps[0]?.id ?? null)))
    }
  }, [flow])

  const selectedStep = flow?.steps.find(s => s.id === selectedStepId) ?? null

  const selectedOp = useMemo(() => {
    if (!selectedStep) return null
    const app = apps.find(a => a.key === selectedStep.app_key)
    if (!app) return null
    const list = selectedStep.type === 'trigger' ? app.triggers : app.actions
    return { app, op: list.find(o => o.key === selectedStep.action_key) ?? null }
  }, [apps, selectedStep])

  useEffect(() => {
    if (!selectedStep) return
    setStepName(selectedStep.name)
    setStepConnId(selectedStep.connection_id ? String(selectedStep.connection_id) : 'none')
    setDraftParams(selectedStep.parameters)
    const jDrafts: Record<string, string> = {}
    const kDrafts: Record<string, KeyValuePair[]> = {}
    const fDrafts: Record<string, FilterRuleItem[]> = {}
    for (const field of selectedOp?.op?.fields ?? []) {
      const val = selectedStep.parameters[field.key] ?? field.defaultValue
      if (field.type === 'json') {
        jDrafts[field.key] = typeof val === 'string' ? val : JSON.stringify(val ?? {}, null, 2)
      } else if (field.type === 'key-value') {
        kDrafts[field.key] = normalizeKeyValue(val)
      } else if (field.type === 'filter-rules') {
        fDrafts[field.key] = normalizeFilterRules(val)
      }
    }
    setJsonDrafts(jDrafts)
    setKvDrafts(kDrafts)
    setFilterDrafts(fDrafts)
    setFocusedSlot(null)
    setDirty(false)
  }, [selectedStep?.id, selectedStep?.updated_at, selectedOp?.op?.key])

  // Keyboard shortcut: Ctrl/⌘+Enter saves the current step
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && selectedStep && !saving) {
        e.preventDefault()
        void saveSelectedStep()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const variablePaths = useMemo(
    () => (flow && selectedStep ? collectVariablePaths(flow.steps, selectedStep.position) : []),
    [flow, selectedStep],
  )

  const webhookUrl = flow ? `${window.location.origin}/api/hooks/${flow.hook_token}` : ''
  const publicFormUrl = flow ? `${window.location.origin}/f/${flow.hook_token}` : ''

  function exportFlowJson() {
    if (!flow) return
    const text = JSON.stringify(buildFlowExport(flow), null, 2)
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${flow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'flow'}.flowkit.json`
    a.click()
    URL.revokeObjectURL(url)
    toast.success('Alur diekspor ke JSON (tanpa rahasia & koneksi).')
  }

  async function saveFlowName() {
    if (!flow || !flowName.trim() || flowName.trim() === flow.name) return
    try {
      await request(flowUrl, 'PATCH', { name: flowName.trim() })
      toast.success('Nama alur diperbarui.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal memperbarui nama alur.')
    }
  }

  async function toggleFlowStatus() {
    if (!flow) return
    const next = flow.status === 'active' ? 'paused' : 'active'
    try {
      await request(flowUrl, 'PATCH', { status: next })
      toast.success(next === 'active' ? 'Alur aktif.' : 'Alur dijeda.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengubah status alur.')
    }
  }

  async function saveHookSecret(clear = false) {
    if (!flow) return
    try {
      await request(flowUrl, 'PATCH', { hook_secret: clear ? null : newHookSecret.trim() })
      setSecretDialogOpen(false)
      setNewHookSecret('')
      toast.success(clear ? 'Secret webhook dihapus.' : 'Secret webhook disimpan terenkripsi.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan secret webhook.')
    }
  }

  async function addStep(appKey: string, op: AppOperationMeta) {
    if (!flow) return
    try {
      const { step } = await request<{ step: Step }>(`${flowUrl}/steps`, 'POST', {
        type: op.type,
        app_key: appKey,
        action_key: op.key,
        name: op.name,
        parameters: defaultParamsFor(op),
      })
      setPickerType(null)
      setPickerSearch('')
      setSelectedStepId(step.id)
      toast.success(`Langkah “${op.name}” ditambahkan.`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menambahkan langkah.')
    }
  }

  async function moveActionStep(stepId: number, direction: -1 | 1) {
    if (!flow) return
    const actions = flow.steps.filter(s => s.type === 'action')
    const idx = actions.findIndex(s => s.id === stepId)
    const targetIdx = idx + direction
    if (idx === -1 || targetIdx < 0 || targetIdx >= actions.length) return
    const ids = actions.map(s => s.id)
    const [moved] = ids.splice(idx, 1)
    ids.splice(targetIdx, 0, moved!)
    try {
      await request(`${flowUrl}/steps/reorder`, 'POST', { stepIds: ids })
      toast.success('Urutan langkah diperbarui.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal mengubah urutan langkah.')
    }
  }

  function buildParamsPayload(): Record<string, unknown> | null {
    const out: Record<string, unknown> = { ...draftParams }
    for (const field of selectedOp?.op?.fields ?? []) {
      if (field.type === 'json') {
        const raw = (jsonDrafts[field.key] ?? '').trim()
        if (!raw) {
          out[field.key] = field.defaultValue ?? {}
        } else {
          try {
            out[field.key] = JSON.parse(raw)
          } catch {
            toast.error(`Field “${field.label}” harus berupa JSON yang valid.`)
            return null
          }
        }
      } else if (field.type === 'key-value') {
        out[field.key] = serializeKeyValue(kvDrafts[field.key] ?? [])
      } else if (field.type === 'filter-rules') {
        out[field.key] = serializeFilterRules(filterDrafts[field.key] ?? [])
      }
    }
    return out
  }

  async function saveSelectedStep(): Promise<boolean> {
    if (!flow || !selectedStep) return false
    const parameters = buildParamsPayload()
    if (!parameters) return false
    setSaving(true)
    try {
      await request(`${flowUrl}/steps/${selectedStep.id}`, 'PATCH', {
        name: stepName.trim() || selectedStep.name,
        connection_id: stepConnId === 'none' ? null : Number(stepConnId),
        parameters,
      })
      setDirty(false)
      toast.success('Langkah disimpan.')
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menyimpan langkah.')
      return false
    } finally {
      setSaving(false)
    }
  }

  async function testSelectedStep() {
    if (!flow || !selectedStep) return
    const ok = await saveSelectedStep()
    if (!ok) return
    setTesting(true)
    try {
      let body: Record<string, unknown> = {}
      if (selectedStep.app_key === 'webhook' && selectedStep.type === 'trigger') {
        try {
          body = { sampleBody: JSON.parse(sampleWebhookBody) }
        } catch {
          toast.error('Contoh payload webhook harus berupa JSON yang valid.')
          setTesting(false)
          return
        }
      }
      const res = await request<{ ok: boolean; kind: string }>(`${flowUrl}/steps/${selectedStep.id}/test`, 'POST', body)
      toast.success(res.kind === 'filtered' ? 'Langkah diuji: kondisi filter tidak cocok.' : 'Langkah berhasil diuji.')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Uji langkah gagal.')
    } finally {
      setTesting(false)
    }
  }

  async function deleteSelectedStep(step: Step) {
    if (!flow) return
    await request(`${flowUrl}/steps/${step.id}`, 'DELETE')
    if (selectedStepId === step.id) setSelectedStepId(null)
    setDirty(false)
    toast.success('Langkah dihapus.')
  }

  function insertVariable(token: string) {
    if (!focusedSlot) {
      void navigator.clipboard?.writeText(token)
      toast.success(`Variabel ${token} disalin ke clipboard.`)
      return
    }
    if (focusedSlot.startsWith('filter:')) {
      const [, idxStr, side] = focusedSlot.split(':')
      const idx = Number(idxStr)
      const rulesKey = selectedOp?.op?.fields.find(f => f.type === 'filter-rules')?.key ?? 'rules'
      setFilterDrafts(prev => ({
        ...prev,
        [rulesKey]: (prev[rulesKey] ?? []).map((r, i) =>
          i === idx ? { ...r, [side === 'right' ? 'right' : 'left']: `${side === 'right' ? r.right : r.left}${token}` } : r,
        ),
      }))
      setDirty(true)
      toast.success(`Variabel ${token} disisipkan.`)
      return
    }
    if (focusedSlot.startsWith('kv:')) {
      const [, fieldKey, idxStr] = focusedSlot.split(':')
      const idx = Number(idxStr)
      if (fieldKey) {
        setKvDrafts(prev => ({
          ...prev,
          [fieldKey]: (prev[fieldKey] ?? []).map((p, i) => (i === idx ? { ...p, value: `${p.value}${token}` } : p)),
        }))
        setDirty(true)
        toast.success(`Variabel ${token} disisipkan.`)
        return
      }
    }
    const field = selectedOp?.op?.fields.find(f => f.key === focusedSlot)
    if (field?.type === 'json') {
      setJsonDrafts(prev => ({ ...prev, [focusedSlot]: (prev[focusedSlot] ?? '') + token }))
    } else {
      setDraftParams(prev => ({ ...prev, [focusedSlot]: `${String(prev[focusedSlot] ?? '')}${token}` }))
    }
    setDirty(true)
    toast.success(`Variabel ${token} disisipkan.`)
  }

  function renderField(field: AppFieldDef) {
    const val = draftParams[field.key]
    if (field.type === 'boolean') {
      return (
        <div key={field.key} className="flex items-center justify-between gap-4 rounded-md border p-3">
          <div>
            <Label>{field.label}</Label>
            {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
          </div>
          <Switch
            checked={Boolean(val ?? field.defaultValue)}
            onCheckedChange={checked => {
              setDraftParams(prev => ({ ...prev, [field.key]: checked }))
              setDirty(true)
            }}
          />
        </div>
      )
    }
    if (field.type === 'select' && field.options) {
      return (
        <div key={field.key} className="space-y-1.5">
          <Label>{field.label}</Label>
          <Select
            value={String(val ?? field.defaultValue ?? '')}
            onValueChange={v => {
              const matched = field.options?.find(o => String(o.value) === v)
              setDraftParams(prev => ({ ...prev, [field.key]: matched ? matched.value : v }))
              setDirty(true)
            }}
          >
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {field.options.map(opt => <SelectItem key={String(opt.value)} value={String(opt.value)}>{opt.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
        </div>
      )
    }
    if (field.type === 'filter-rules') {
      return (
        <div key={field.key} className="space-y-1.5">
          <Label>{field.label}</Label>
          <FilterRulesEditor
            rules={filterDrafts[field.key] ?? []}
            onFocusSlot={setFocusedSlot}
            onChange={next => {
              setFilterDrafts(prev => ({ ...prev, [field.key]: next }))
              setDirty(true)
            }}
          />
        </div>
      )
    }
    if (field.type === 'key-value') {
      return (
        <div key={field.key} className="space-y-1.5">
          <Label>{field.label}</Label>
          <KeyValueEditor
            fieldKey={field.key}
            pairs={kvDrafts[field.key] ?? []}
            onFocusSlot={setFocusedSlot}
            onChange={next => {
              setKvDrafts(prev => ({ ...prev, [field.key]: next }))
              setDirty(true)
            }}
          />
        </div>
      )
    }
    if (field.type === 'json') {
      return (
        <div key={field.key} className="space-y-1.5">
          <Label>{field.label} <span className="font-normal text-muted-foreground">(JSON)</span></Label>
          <Textarea
            rows={4}
            className="font-mono text-xs"
            value={jsonDrafts[field.key] ?? ''}
            onFocus={() => setFocusedSlot(field.key)}
            onChange={e => {
              setJsonDrafts(prev => ({ ...prev, [field.key]: e.target.value }))
              setDirty(true)
            }}
          />
          {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
        </div>
      )
    }
    if (field.type === 'text') {
      return (
        <div key={field.key} className="space-y-1.5">
          <Label>{field.label}</Label>
          <Textarea
            rows={4}
            placeholder={field.placeholder}
            value={val === undefined || val === null ? '' : String(val)}
            onFocus={() => setFocusedSlot(field.key)}
            onChange={e => {
              setDraftParams(prev => ({ ...prev, [field.key]: e.target.value }))
              setDirty(true)
            }}
          />
          {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
        </div>
      )
    }
    return (
      <div key={field.key} className="space-y-1.5">
        <Label>{field.label}</Label>
        <Input
          type={field.type === 'number' && !field.supportsVariables ? 'number' : 'text'}
          placeholder={field.placeholder}
          value={val === undefined || val === null ? '' : String(val)}
          onFocus={() => setFocusedSlot(field.key)}
          onChange={e => {
            const raw = e.target.value
            const next = field.type === 'number' && raw !== '' && !raw.includes('{{') && Number.isFinite(Number(raw)) ? Number(raw) : raw
            setDraftParams(prev => ({ ...prev, [field.key]: next }))
            setDirty(true)
          }}
        />
        {field.description && <p className="text-xs text-muted-foreground">{field.description}</p>}
      </div>
    )
  }

  if (isLoading) return <div className="h-64 animate-pulse rounded-lg border bg-muted/40" />
  if (error || !flow) {
    return (
      <PageHeader
        back={{ to: '/app/flows', label: 'Kembali ke daftar alur' }}
        title="Alur tidak ditemukan"
        description={error instanceof Error ? error.message : 'Pastikan alur tersebut masih ada.'}
      />
    )
  }

  const triggerStep = flow.steps.find(s => s.type === 'trigger') ?? null
  const actionSteps = flow.steps.filter(s => s.type === 'action')
  const triggerOpMeta = triggerStep
    ? apps.find(a => a.key === triggerStep.app_key)?.triggers.find(t => t.key === triggerStep.action_key)
    : undefined
  const hasWebhookTrigger = triggerOpMeta?.triggerMode === 'webhook'
  const hasFormTrigger = triggerOpMeta?.triggerMode === 'form'
  const webhookOp = apps.find(a => a.key === 'webhook')?.triggers[0]
  const schedulerOp = apps.find(a => a.key === 'scheduler')?.triggers[0]

  const pickerQuery = pickerSearch.trim().toLowerCase()
  const filteredPickerApps = apps
    .map(app => {
      const ops = (pickerType === 'trigger' ? app.triggers : app.actions).filter(
        op => !pickerQuery || app.name.toLowerCase().includes(pickerQuery) || op.name.toLowerCase().includes(pickerQuery) || op.description.toLowerCase().includes(pickerQuery),
      )
      return { app, ops }
    })
    .filter(item => item.ops.length > 0)

  const curlSnippet = `curl -X POST "${webhookUrl}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"order_id":"ORD-101","status":"paid","amount":150000}'`

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: '/app/flows', label: 'Daftar alur' }}
        title={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Nama alur"
              className="h-9 max-w-sm text-lg font-semibold"
              value={flowName}
              onChange={e => setFlowName(e.target.value)}
              onBlur={() => void saveFlowName()}
              onKeyDown={e => { if (e.key === 'Enter') void saveFlowName() }}
            />
            <Badge variant={flow.status === 'active' ? 'success' : flow.status === 'paused' ? 'warning' : 'secondary'}>
              {flow.status === 'active' ? 'Aktif' : flow.status === 'paused' ? 'Dijeda' : 'Draf'}
            </Badge>
          </div>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="outline" asChild>
              <Link to={`/app/executions?flowId=${flow.id}`}><History className="size-3.5" />Riwayat</Link>
            </Button>
            <Button size="sm" variant="outline" onClick={exportFlowJson}>
              <Download className="size-3.5" />Ekspor JSON
            </Button>
            {hasFormTrigger && (
              <Button size="sm" variant="outline" asChild>
                <a href={publicFormUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" />Buka formulir</a>
              </Button>
            )}
            {hasWebhookTrigger && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard?.writeText(webhookUrl)
                    toast.success('URL webhook disalin.')
                  }}
                >
                  <Copy className="size-3.5" />Salin webhook
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSecretDialogOpen(true)}>
                  <KeyRound className="size-3.5" />{flow.has_hook_secret ? 'Secret aktif' : 'Atur secret'}
                </Button>
              </>
            )}
            <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
              <span>Aktif</span>
              <Switch checked={flow.status === 'active'} onCheckedChange={() => void toggleFlowStatus()} />
            </div>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[360px_1fr] lg:items-start">
        {/* Left: Vertical pipeline */}
        <div className="flex flex-col items-center">
          {triggerStep ? (
            <Card
              onClick={() => setSelectedStepId(triggerStep.id)}
              className={`w-full cursor-pointer p-4 transition ${selectedStepId === triggerStep.id ? 'border-primary ring-2 ring-primary/20' : 'hover:border-primary/40'}`}
            >
              <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                <span className="font-semibold uppercase tracking-wide text-primary">Trigger</span>
                {triggerStep.last_test !== null && <span className="inline-flex items-center gap-1 text-emerald-600"><Check className="size-3" />Teruji</span>}
              </div>
              <p className="font-semibold">{triggerStep.name || `${triggerStep.app_key}.${triggerStep.action_key}`}</p>
              <p className="mt-1 truncate text-xs text-muted-foreground">{summarizeStep(triggerStep)}</p>
            </Card>
          ) : (
            <Button variant="outline" className="w-full border-dashed py-8" onClick={() => setPickerType('trigger')}>
              <Zap className="size-4" />Pilih Trigger
            </Button>
          )}

          {actionSteps.map((step, idx) => (
            <div key={step.id} className="flex w-full flex-col items-center">
              <ArrowDown className="my-2 size-4 text-muted-foreground" />
              <Card
                onClick={() => setSelectedStepId(step.id)}
                className={`w-full cursor-pointer p-4 transition ${selectedStepId === step.id ? 'border-primary ring-2 ring-primary/20' : 'hover:border-primary/40'}`}
              >
                <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="font-semibold uppercase tracking-wide">Aksi {step.position}</span>
                  <div className="flex items-center gap-1">
                    {step.last_test !== null && <span className="mr-1 inline-flex items-center gap-1 text-emerald-600"><Check className="size-3" />Teruji</span>}
                    {actionSteps.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          aria-label={`Pindahkan langkah ${step.position} ke atas`}
                          onClick={e => { e.stopPropagation(); void moveActionStep(step.id, -1) }}
                          className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === actionSteps.length - 1}
                          aria-label={`Pindahkan langkah ${step.position} ke bawah`}
                          onClick={e => { e.stopPropagation(); void moveActionStep(step.id, 1) }}
                          className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <p className="font-semibold">{step.name || `${step.app_key}.${step.action_key}`}</p>
                <p className="mt-1 truncate text-xs text-muted-foreground">{summarizeStep(step)}</p>
              </Card>
            </div>
          ))}

          <ArrowDown className="my-2 size-4 text-muted-foreground" />
          <Button variant="outline" className="w-full border-dashed" onClick={() => setPickerType('action')}>
            <Plus className="size-4" />Tambah langkah aksi
          </Button>
        </div>

        {/* Right: Step Inspector */}
        <Card className="p-5">
          {!selectedStep || !selectedOp?.op ? (
            <div className="space-y-4 py-8 text-center">
              <div className="mx-auto max-w-md space-y-1">
                <p className="font-semibold">Mulai rangkai alur Anda</p>
                <p className="text-sm text-muted-foreground">
                  Pilih pemicu (trigger) pertama untuk menentukan kapan alur ini dijalankan, lalu tambahkan satu atau lebih aksi.
                </p>
              </div>
              {!triggerStep && (
                <div className="flex flex-wrap justify-center gap-2">
                  {webhookOp && (
                    <Button size="sm" onClick={() => void addStep('webhook', webhookOp)}>
                      <Zap className="size-4" />Mulai dari Webhook
                    </Button>
                  )}
                  {schedulerOp && (
                    <Button size="sm" variant="outline" onClick={() => void addStep('scheduler', schedulerOp)}>
                      <Clock className="size-4" />Mulai dari Jadwal Berkala
                    </Button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{selectedOp.app.name}</Badge>
                    <span className="font-mono text-xs text-muted-foreground">{selectedStep.app_key}.{selectedStep.action_key}</span>
                    {dirty && <Badge variant="warning">Belum disimpan</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{selectedOp.op.description}</p>
                </div>
                <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setRemovingStep(selectedStep)}>
                  <Trash2 className="size-4" />Hapus
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="step-label">Nama langkah</Label>
                <Input id="step-label" value={stepName} onChange={e => { setStepName(e.target.value); setDirty(true) }} />
              </div>

              {selectedOp.op.triggerMode === 'form' && selectedStep.type === 'trigger' && (
                <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                  <Label>URL Formulir Publik</Label>
                  <div className="flex gap-2">
                    <Input readOnly className="bg-background font-mono text-xs" value={publicFormUrl} />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(publicFormUrl)
                        toast.success('URL formulir disalin.')
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    <Button type="button" variant="outline" size="sm" asChild>
                      <a href={publicFormUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /></a>
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Aktifkan alur agar pengunjung dapat membuka halaman formulir ini.
                  </p>
                </div>
              )}

              {selectedOp.op.triggerMode === 'webhook' && selectedStep.type === 'trigger' && (
                <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                  <Label>URL Webhook</Label>
                  <div className="flex gap-2">
                    <Input readOnly className="bg-background font-mono text-xs" value={webhookUrl} />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(webhookUrl)
                        toast.success('URL webhook disalin.')
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => setShowCurl(v => !v)}>
                      <Terminal className="size-3.5" />curl
                    </Button>
                  </div>
                  {showCurl && (
                    <div className="space-y-1.5">
                      <pre className="overflow-x-auto rounded bg-muted p-2.5 font-mono text-xs">{curlSnippet}</pre>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          void navigator.clipboard?.writeText(curlSnippet)
                          toast.success('Perintah curl disalin.')
                        }}
                      >
                        <Copy className="size-3.5" />Salin perintah curl
                      </Button>
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Saat alur masih <strong>Draf</strong>, kirim request ke URL ini untuk merekam contoh payload ke pemilih variabel.
                  </p>
                </div>
              )}

              {(selectedOp.app.requiresConnection || selectedOp.app.authFields.length > 0) && (
                <div className="space-y-1.5">
                  <Label>
                    Koneksi {!selectedOp.app.requiresConnection && <span className="font-normal text-muted-foreground">(opsional)</span>}
                  </Label>
                  <Select value={stepConnId} onValueChange={v => { setStepConnId(v); setDirty(true) }}>
                    <SelectTrigger><SelectValue placeholder="Pilih koneksi" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tanpa koneksi</SelectItem>
                      {connections.filter(c => c.app_key === selectedStep.app_key).map(c => (
                        <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {variablePaths.length > 0 && (
                <div className="space-y-1.5 rounded-md border bg-muted/30 p-3">
                  <p className="text-xs font-medium text-muted-foreground">
                    Variabel dari langkah sebelumnya {focusedSlot ? '(klik untuk langsung menyisipkan)' : '(fokuskan input dulu, atau klik untuk salin)'}:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {variablePaths.map(token => (
                      <button
                        key={token}
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => insertVariable(token)}
                        className="rounded border bg-background px-2 py-0.5 font-mono text-xs text-primary hover:bg-accent"
                      >
                        {token}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-4">
                {selectedOp.op.fields.map(renderField)}
              </div>

              {selectedOp.op.triggerMode === 'form' && selectedStep.type === 'trigger' && (
                <div className="space-y-2 rounded-md border bg-muted/20 p-3">
                  <Label>URL Formulir Publik</Label>
                  <div className="flex gap-2">
                    <Input readOnly className="bg-background font-mono text-xs" value={publicFormUrl} />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(publicFormUrl)
                        toast.success('URL formulir disalin.')
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                    <Button type="button" variant="outline" size="sm" asChild>
                      <a href={publicFormUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /></a>
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Aktifkan alur agar pengunjung dapat membuka halaman formulir ini.
                  </p>
                </div>
              )}

              {selectedOp.op.triggerMode === 'webhook' && selectedStep.type === 'trigger' && (
                <div className="space-y-1.5">
                  <Label>Contoh Payload Uji (JSON)</Label>
                  <Textarea rows={4} className="font-mono text-xs" value={sampleWebhookBody} onChange={e => setSampleWebhookBody(e.target.value)} />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={() => void saveSelectedStep()} disabled={saving || testing}>
                    <Save className="size-4" />Simpan langkah
                  </Button>
                  <Button variant="outline" onClick={() => void testSelectedStep()} disabled={saving || testing}>
                    <Play className="size-4" />{testing ? 'Menguji…' : 'Uji langkah'}
                  </Button>
                </div>
                <span className="hidden text-xs text-muted-foreground sm:inline">Pintasan: Ctrl/⌘+Enter</span>
              </div>

              {selectedStep.last_test !== null && (
                <div className="space-y-1.5">
                  <Label>Output Uji Terakhir</Label>
                  <pre className="max-h-60 overflow-auto rounded-md bg-muted p-3 font-mono text-xs">
                    {JSON.stringify(selectedStep.last_test, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {/* Add Trigger / Action Picker */}
      <Dialog open={pickerType !== null} onOpenChange={open => { if (!open) { setPickerType(null); setPickerSearch('') } }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{pickerType === 'trigger' ? 'Pilih Trigger' : 'Tambah Langkah Aksi'}</DialogTitle>
            <DialogDescription>Cari dan pilih aplikasi beserta operasi yang ingin dijalankan.</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Cari webhook, filter, http, formatter, delay…"
              value={pickerSearch}
              onChange={e => setPickerSearch(e.target.value)}
            />
          </div>
          <div className="space-y-4 py-1">
            {filteredPickerApps.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">Tidak ada aplikasi atau operasi yang cocok.</p>
            ) : (
              filteredPickerApps.map(({ app, ops }) => (
                <div key={app.key} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{app.name}</p>
                      <p className="text-xs text-muted-foreground">{app.description}</p>
                    </div>
                    <Badge variant={app.category === 'core' ? 'secondary' : 'outline'}>
                      {app.category === 'core' ? 'Core' : 'Integrasi'}
                    </Badge>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {ops.map(op => (
                      <button
                        key={op.key}
                        type="button"
                        onClick={() => void addStep(app.key, op)}
                        className="rounded-lg border p-3 text-left transition hover:border-primary hover:bg-accent/50"
                      >
                        <p className="text-sm font-medium">{op.name}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{op.description}</p>
                      </button>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Hook Secret Dialog */}
      <Dialog open={secretDialogOpen} onOpenChange={setSecretDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rahasia Verifikasi Webhook</DialogTitle>
            <DialogDescription>
              Dipakai bila mode verifikasi trigger diatur ke Header Secret atau HMAC-SHA256. Disimpan terenkripsi.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="hook-secret">Secret baru</Label>
            <Input id="hook-secret" type="password" placeholder="whsec_…" value={newHookSecret} onChange={e => setNewHookSecret(e.target.value)} />
          </div>
          <DialogFooter className="flex-wrap justify-between gap-2">
            {flow.has_hook_secret && (
              <Button variant="destructive" onClick={() => void saveHookSecret(true)}>Hapus secret</Button>
            )}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setSecretDialogOpen(false)}>Batal</Button>
              <Button onClick={() => void saveHookSecret(false)} disabled={!newHookSecret.trim()}>Simpan secret</Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={removingStep !== null}
        onOpenChange={open => { if (!open) setRemovingStep(null) }}
        destructive
        confirmLabel="Hapus langkah"
        title={`Hapus langkah “${removingStep?.name ?? ''}”?`}
        description="Variabel dari langkah ini yang dipakai langkah berikutnya perlu disesuaikan."
        onConfirm={() => removingStep && deleteSelectedStep(removingStep)}
      />
    </div>
  )
}

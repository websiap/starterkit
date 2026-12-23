/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { PrincipalRef, WorkflowDetail, WorkflowSummary } from '@/features/alurkerja/contract'
import { describeRule, MAX_EVERY, WEEKDAY_LABELS, type Schedule, type ScheduleInput, type ScheduleRule, type ScheduleUnit } from '@/features/alurkerja/contract-automation'
import { isoDateInTimezone } from '@/features/alurkerja/dates'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { FormSheet } from '@/ui/FormSheet'
import { request } from '@/ui/shared'
import { defaultRoleMap, RoleSelects } from './RoleSelects'
import { orgTimezone } from './time'

const UNITS: Record<ScheduleUnit, string> = { day: 'Hari', week: 'Minggu', month: 'Bulan' }
/** Monday first, as `describeRule` writes them. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]
export const SELECT_CLASS = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'

function newInput(): ScheduleInput {
  return {
    workflowId: 0, title: '', roleMap: {}, active: true,
    rule: { unit: 'week', every: 1, weekdays: [1], monthDay: 1, time: '08:00', startDate: isoDateInTimezone(Date.now(), orgTimezone()) },
  }
}

/** Makes a schedule, or changes `schedule`. Mount it with a `key` per schedule: it reads its props once. */
export function ScheduleSheet({ schedule, workflows, onClose, onSaved }: {
  schedule: Schedule | null
  workflows: WorkflowSummary[]
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [initial] = useState<ScheduleInput>(() => (schedule
    ? { workflowId: schedule.workflowId, title: schedule.title, roleMap: schedule.roleMap, rule: schedule.rule, active: schedule.active }
    : newInput()))
  const [input, setInput] = useState(initial)
  /** Roles the user chose; until then a new schedule shows the workflow's own defaults. */
  const [roles, setRoles] = useState<Record<string, PrincipalRef> | null>(schedule ? schedule.roleMap : null)
  const [busy, setBusy] = useState(false)
  const { data: workflow } = useQuery<WorkflowDetail>({ queryKey: [`/api/alurkerja/workflows/${input.workflowId}`], enabled: input.workflowId > 0 })
  const slots = (workflow?.publishedSchema ?? workflow?.draft)?.roleSlots ?? []
  const roleMap = roles ?? defaultRoleMap(slots)
  const { rule } = input
  const setRule = (change: Partial<ScheduleRule>) => setInput({ ...input, rule: { ...rule, ...change } })

  async function save() {
    setBusy(true)
    try {
      await request(schedule ? `/api/alurkerja/schedules/${schedule.id}` : '/api/alurkerja/schedules', schedule ? 'PUT' : 'POST', { ...input, roleMap })
      await onSaved()
      toast.success('Jadwal disimpan.')
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <FormSheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={schedule ? 'Ubah jadwal' : 'Jadwal baru'}
      description="Eksekusi dimulai otomatis atas nama Anda, dengan versi alur yang terbit saat itu."
      dirty={JSON.stringify(input) !== JSON.stringify(initial) || (roles !== null && JSON.stringify(roles) !== JSON.stringify(initial.roleMap))}
      busy={busy}
      onSubmit={() => void save()}
    >
      <div className="space-y-2">
        <Label htmlFor="ak-schedule-workflow">Alur kerja</Label>
        <select
          id="ak-schedule-workflow"
          required
          className={SELECT_CLASS}
          value={input.workflowId || ''}
          onChange={(e) => { setInput({ ...input, workflowId: Number(e.target.value) }); setRoles(null) }}
        >
          <option value="" disabled>Pilih alur kerja</option>
          {workflows.map((w) => <option key={w.id} value={w.id}>{w.emoji} {w.title}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="ak-schedule-title">Judul eksekusi (opsional)</Label>
        <Input id="ak-schedule-title" maxLength={160} value={input.title} placeholder="Tutup buku {{tanggal}}" onChange={(e) => setInput({ ...input, title: e.target.value })} />
        <p className="text-xs text-muted-foreground">{'{{tanggal}} diganti tanggal eksekusi dimulai. Kosongkan untuk memakai judul alur dan tanggalnya.'}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="ak-schedule-every">Ulangi setiap</Label>
          <div className="flex gap-2">
            <Input id="ak-schedule-every" type="number" required min={1} max={MAX_EVERY[rule.unit]} value={rule.every || ''} className="w-20" onChange={(e) => setRule({ every: Number(e.target.value) })} />
            <select aria-label="Satuan pengulangan" className={SELECT_CLASS} value={rule.unit} onChange={(e) => setRule({ unit: e.target.value as ScheduleUnit })}>
              {(Object.keys(UNITS) as ScheduleUnit[]).map((unit) => <option key={unit} value={unit}>{UNITS[unit]}</option>)}
            </select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="ak-schedule-time">Pukul</Label>
          <Input id="ak-schedule-time" type="time" required value={rule.time} onChange={(e) => setRule({ time: e.target.value })} />
        </div>
      </div>
      {rule.unit === 'week' && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Pada hari</legend>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((day) => {
              const on = rule.weekdays.includes(day)
              return (
                <Button key={day} type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on}
                  onClick={() => setRule({ weekdays: on ? rule.weekdays.filter((d) => d !== day) : [...rule.weekdays, day] })}>
                  {WEEKDAY_LABELS[day]}
                </Button>
              )
            })}
          </div>
        </fieldset>
      )}
      {rule.unit === 'month' && (
        <div className="space-y-2">
          <Label htmlFor="ak-schedule-day">Pada tanggal</Label>
          <Input id="ak-schedule-day" type="number" required min={1} max={31} value={rule.monthDay || ''} className="w-24" onChange={(e) => setRule({ monthDay: Number(e.target.value) })} />
          {rule.monthDay > 28 && <p className="text-xs text-muted-foreground">Pada bulan yang lebih pendek, dijalankan di hari terakhir bulan itu.</p>}
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="ak-schedule-start">Mulai tanggal</Label>
        <Input id="ak-schedule-start" type="date" required value={rule.startDate} onChange={(e) => setRule({ startDate: e.target.value })} />
        <p className="text-xs text-muted-foreground">
          {rule.every >= 1 && (rule.unit !== 'week' || rule.weekdays.length > 0) ? `${describeRule(rule)}. ` : ''}Jam mengikuti zona waktu organisasi ({orgTimezone()}).
        </p>
      </div>
      <RoleSelects slots={slots} value={roleMap} onChange={setRoles} />
      <label className="flex items-center gap-2.5 text-sm">
        <Switch checked={input.active} onCheckedChange={(active) => setInput({ ...input, active })} />
        Jadwal aktif
      </label>
    </FormSheet>
  )
}

/** @jsxImportSource react */
import { Fragment, cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react'
import { Label } from '@/ui/components/label'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

export type FieldControlProps = {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
  'aria-required'?: true
}

type FieldProps = {
  /** Overrides the generated id (handy when focusing or anchoring a specific control). */
  id?: string
  label: ReactNode
  /** Helper text shown under the control and linked via aria-describedby. */
  hint?: ReactNode
  /** Validation error announced with role="alert" and linked via aria-describedby. */
  error?: ReactNode
  /** Marks the field as required and sets aria-required on the control. */
  required?: boolean
  /** Marks the field as optional when not required. */
  optional?: boolean
  /** Renders a <fieldset><legend> for radio or checkbox groups instead of <label>. */
  group?: boolean
  className?: string
  /**
   * A single control (Input, Textarea, NumberInput, PasswordInput, Combobox, native <select>)
   * or a render function receiving `{ id, aria-describedby, aria-invalid, aria-required }`
   * (ideal for Radix Select, where the props belong on SelectTrigger).
   */
  children: ReactNode | ((props: FieldControlProps) => ReactNode)
}

function joinIds(...ids: (string | undefined | false | null)[]): string | undefined {
  const value = ids.filter(Boolean).join(' ')
  return value || undefined
}

function LabelMark({ required, optional }: { required?: boolean; optional?: boolean }) {
  if (required) return <>
    <span className="ml-1 text-destructive" aria-hidden="true">*</span>
    <span className="sr-only"> ({t('wajib')})</span>
  </>
  if (optional) return <span className="ml-1.5 text-xs font-normal text-muted-foreground">({t('opsional')})</span>
  return null
}

/** Standalone error text announced as an alert. */
export function FieldError({ id, children, className }: { id?: string; children?: ReactNode; className?: string }) {
  if (children === undefined || children === null || children === false || children === '') return null
  return <p id={id} role="alert" className={cn('text-xs text-destructive', className)}>{children}</p>
}

/** Connects a label, control, hint, and error message with matching id, aria-describedby, and aria-invalid. */
export function Field({ id, label, hint, error, required = false, optional = false, group = false, className, children }: FieldProps) {
  const generated = useId()
  const hasError = error !== undefined && error !== null && error !== false && error !== ''
  const isElement = typeof children !== 'function' && isValidElement<Record<string, unknown>>(children) && children.type !== Fragment
  const childProps = isElement ? (children as ReactElement<Record<string, unknown>>).props : undefined
  const childId = typeof childProps?.id === 'string' ? childProps.id : undefined
  const controlId = id ?? childId ?? generated
  const hintId = hint ? `${controlId}-hint` : undefined
  const errorId = hasError ? `${controlId}-error` : undefined
  const describedBy = joinIds(typeof childProps?.['aria-describedby'] === 'string' ? childProps['aria-describedby'] : undefined, hintId, errorId)

  const controlProps: FieldControlProps = {
    id: controlId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(hasError ? { 'aria-invalid': true as const } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  }

  const messages = <>
    {hint && <p id={hintId} className="text-xs text-muted-foreground">{hint}</p>}
    <FieldError id={errorId}>{error}</FieldError>
  </>

  if (group) {
    return <fieldset
      id={id}
      aria-describedby={joinIds(hintId, errorId)}
      aria-invalid={hasError || undefined}
      aria-required={required || undefined}
      className={cn('min-w-0 space-y-2', className)}
    >
      <legend className="mb-2 text-sm leading-none font-medium">{label}<LabelMark required={required} optional={optional} /></legend>
      {typeof children === 'function' ? children(controlProps) : children}
      {messages}
    </fieldset>
  }

  const control = typeof children === 'function'
    ? children(controlProps)
    : isElement
      ? cloneElement(children as ReactElement<Record<string, unknown>>, {
          id: controlId,
          ...(describedBy ? { 'aria-describedby': describedBy } : {}),
          ...(hasError || childProps?.['aria-invalid'] ? { 'aria-invalid': true } : {}),
          ...(required || childProps?.['aria-required'] ? { 'aria-required': true } : {}),
        })
      : children

  return <div className={cn('min-w-0 space-y-2', className)}>
    <Label htmlFor={controlId} className="inline-flex items-baseline gap-0 leading-snug">{label}<LabelMark required={required} optional={optional} /></Label>
    {control}
    {messages}
  </div>
}

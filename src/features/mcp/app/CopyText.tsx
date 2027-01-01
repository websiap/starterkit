/** @jsxImportSource react */
import { t } from '@/locale'
import { CopyButton } from '@/ui/CopyButton'

/** An address, command or configuration as text, with a button that copies it. `label` names the button. */
export function CopyText({ text, label }: { text: string; label: string }) {
  return <div className="flex items-start gap-2">
    <code className="block max-h-48 min-w-0 flex-1 overflow-auto rounded-md border bg-muted px-3 py-2 text-sm wrap-anywhere whitespace-pre-wrap">{text}</code>
    <CopyButton text={text} label={label} size="icon" className="shrink-0" successMessage={t('Disalin.')} />
  </div>
}

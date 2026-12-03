/** @jsxImportSource react */
import { Check } from 'lucide-react'
import { PRODUCT_COLORS } from '@/features/feedback/contract'

/** The product colours as swatches. A colour saved before the palette changed still shows as chosen. */
export function ColorPicker({ value, onChange, id }: { value: string; onChange: (color: string) => void; id?: string }) {
  return <div id={id} role="radiogroup" aria-label="Warna produk" className="flex flex-wrap gap-2">
    {PRODUCT_COLORS.map(color => <button key={color} type="button" role="radio" aria-checked={value === color} aria-label={`Warna ${color}`}
      onClick={() => onChange(color)} className="grid size-8 place-items-center rounded-full ring-offset-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:ring-2 aria-checked:ring-foreground"
      style={{ background: color }}>
      {value === color && <Check className="size-4 text-white" />}
    </button>)}
  </div>
}

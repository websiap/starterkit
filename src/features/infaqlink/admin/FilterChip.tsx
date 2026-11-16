/** @jsxImportSource react */

import { Plus, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button } from "@/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/components/popover";
import { cn } from "@/ui/utils";

/**
 * A filter chip: dashed "+ Label" when empty, solid "Label: value ×" when set.
 * The popover body gets `close` so its "Terapkan" button can dismiss it.
 */
export function FilterChip({
  label,
  value,
  onClear,
  children,
}: {
  label: string;
  value: string | null;
  onClear: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const set = Boolean(value);
  return (
    <div
      className={cn(
        "inline-flex h-8 items-center rounded-md border text-sm font-medium max-md:h-10",
        set ? "border-primary/30 bg-secondary text-foreground" : "border-dashed border-border-strong bg-card text-muted-foreground"
      )}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" className="inline-flex h-full items-center gap-1.5 rounded-md px-2.5 focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-none">
            {!set && <Plus className="size-3.5" aria-hidden />}
            {label}
            {set && (
              <>
                : <span className="max-w-48 truncate font-semibold text-secondary-foreground">{value}</span>
              </>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent>{children(() => setOpen(false))}</PopoverContent>
      </Popover>
      {set && (
        <button
          type="button"
          onClick={onClear}
          aria-label={`Hapus filter ${label}`}
          className="inline-flex h-full items-center rounded-md pr-2 pl-0.5 text-muted-foreground hover:text-foreground focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-none"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function ApplyRow({ onApply, onReset }: { onApply: () => void; onReset?: () => void }) {
  return (
    <div className="mt-3 flex justify-end gap-2">
      {onReset && (
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>
          Reset
        </Button>
      )}
      <Button type="button" size="sm" onClick={onApply}>
        Terapkan
      </Button>
    </div>
  );
}

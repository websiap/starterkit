/** @jsxImportSource react */
import * as React from "react"
import { cn } from "@/ui/utils"
import { Switch as SwitchPrimitive } from "radix-ui"

function Switch({
  className,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        "peer inline-flex h-[1.15rem] w-8 shrink-0 items-center rounded-full border shadow-xs transition-all outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:border-transparent data-[state=checked]:bg-primary data-[state=unchecked]:border-input data-[state=unchecked]:bg-muted dark:data-[state=unchecked]:bg-background",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full ring-0 transition-transform data-[state=checked]:size-4 data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=checked]:bg-background dark:data-[state=checked]:bg-primary-foreground data-[state=unchecked]:size-3.5 data-[state=unchecked]:translate-x-[1px] data-[state=unchecked]:bg-muted-foreground"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }

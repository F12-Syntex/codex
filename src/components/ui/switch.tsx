"use client"

import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/** Switch. default: track 44×26, knob 20 · sm: track 32×20, knob 14. The knob is white when off, ink on accent when on. */
function Switch({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch focus-ring relative inline-flex shrink-0 cursor-pointer items-center rounded-full p-0.75",
        "transition-colors duration-200 ease-apple data-[state=checked]:bg-brand data-[state=unchecked]:bg-[var(--switch-off)]",
        "disabled:cursor-not-allowed disabled:opacity-40",
        "data-[size=default]:h-6.5 data-[size=default]:w-11 data-[size=sm]:h-5 data-[size=sm]:w-8",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          "pointer-events-none block rounded-full bg-white transition-[translate,background-color] duration-200 ease-spring",
          "data-[state=checked]:bg-brand-fg data-[state=unchecked]:translate-x-0",
          "group-data-[size=default]/switch:size-5 group-data-[size=default]/switch:data-[state=checked]:translate-x-4.5",
          "group-data-[size=sm]/switch:size-3.5 group-data-[size=sm]/switch:data-[state=checked]:translate-x-3"
        )}
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }

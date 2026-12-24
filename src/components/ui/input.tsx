import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Input — a recessed `rounded-md` well (conventions §6). Sits slightly
 * *into* the surface (inner top shadow) instead of on it; on focus it lifts to a lit accent edge with a
 * soft halo that blooms in on a spring.
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-9 w-full min-w-0 rounded-md bg-fill-secondary px-3 text-sm text-label outline-none",
        "transition-[background-color,box-shadow] duration-150",
        "placeholder:text-label-tertiary selection:bg-brand/30 hover:bg-fill",
        "file:mr-2 file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-label",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-40",
        "focus-visible:shadow-[0_0_0_2px_var(--accent-brand)]",
        "aria-invalid:shadow-[0_0_0_2px_var(--system-red)]",
        className
      )}
      {...props}
    />
  )
}

export { Input }

"use client"

import * as React from "react"
import { Slider as SliderPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * Slider — Tahoe-style: a slim recessed 4px capsule track, an accent range
 * with an ink bloom at its leading edge, and a horizontal capsule knob that
 * swells on hover and grows into a lens while dragged (spring).
 * Knob behaviour adapted from 21st.dev "Spring slider" (halaska-studio,
 * id 34778) onto the Radix Slider (API unchanged).
 */
function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root>) {
  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max]
  )

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        "group/slider relative flex w-full cursor-pointer touch-none items-center select-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40",
        "data-[orientation=horizontal]:h-5 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-5 data-[orientation=vertical]:flex-col",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow rounded-full bg-fill data-[orientation=horizontal]:h-1 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute rounded-full bg-brand data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full"
        />
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          className={cn(
            // Physical white knob in every appearance (Apple sliders).
            "block size-4 shrink-0 cursor-grab rounded-full bg-label outline-none",
            "transition-[scale,box-shadow] duration-[420ms] ease-spring",
            "group-hover/slider:scale-105 active:scale-110 active:cursor-grabbing active:duration-200",
            "focus-visible:shadow-[0_0_0_2px_var(--canvas),0_0_0_4px_var(--accent-brand)]",
            "data-[disabled]:pointer-events-none"
          )}
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }

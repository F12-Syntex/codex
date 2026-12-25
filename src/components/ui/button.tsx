import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * Button. Text buttons are capsules: the accent one is the page's single main action, `secondary`
 * is the quiet one, `ghost` has no fill until hovered. Icon buttons are 8px squares.
 * `variant="cover"` is the main action on a book-coloured plane (ink on colour, not accent).
 */
const buttonVariants = cva(
  "focus-ring pressable relative inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap select-none disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5",
  {
    variants: {
      variant: {
        default: "bg-brand font-bold text-brand-fg hover:brightness-108",
        cover: "bg-label font-bold text-canvas hover:shadow-[0_0_0_3px_var(--fill)]",
        destructive: "bg-danger/15 text-danger hover:bg-danger/20",
        outline: "text-label shadow-[inset_0_0_0_1px_var(--separator-strong)] hover:bg-fill-tertiary data-[state=open]:bg-fill-tertiary",
        secondary: "bg-fill-secondary text-label hover:bg-fill data-[state=open]:bg-fill",
        ghost: "font-medium text-label-secondary hover:bg-fill-secondary hover:text-label data-[state=open]:bg-fill-secondary data-[state=open]:text-label",
        link: "rounded-sm text-brand underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 text-sm",
        xs: "h-7 gap-1.5 px-3 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-8.5 px-3.5 text-sm [&_svg:not([class*='size-'])]:size-4",
        lg: "h-11 px-5 text-base",
        icon: "size-9 rounded-md",
        "icon-xs": "size-7 rounded-sm [&_svg:not([class*='size-'])]:size-4",
        "icon-sm": "size-8 rounded-md",
        "icon-lg": "size-10 rounded-md [&_svg:not([class*='size-'])]:size-5",
      },
      shape: {
        default: "",
        pill: "rounded-full",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
      shape: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  shape = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      data-shape={shape}
      className={cn(buttonVariants({ variant, size, shape, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }

"use client";

/**
 * ListGroup / ListRow — plain rows under a heading, split by thin lines. No box.
 *
 *   <ListGroup title="Library" footer="Scans run in the background.">
 *     <ListRow icon={<Folder />} iconColor="blue" label="Library folder" description="~/Books">
 *       <Button size="sm" variant="secondary">Change…</Button>
 *     </ListRow>
 *   </ListGroup>
 */

import * as React from "react";
import { cn } from "@/lib/utils";

const ICON_TINTS = {
  blue: "text-info",
  indigo: "text-label-secondary",
  purple: "text-label-secondary",
  pink: "text-brand",
  red: "text-danger",
  orange: "text-warning",
  yellow: "text-warning",
  green: "text-success",
  teal: "text-label-secondary",
  gray: "text-label-secondary",
  accent: "text-brand",
} as const;

export type ListIconTint = keyof typeof ICON_TINTS;

/** A row's glyph. Colour only says something: danger, success, warning, or the accent. */
export function ListIcon({ tint = "accent", children, className }: { tint?: ListIconTint; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center [&_svg]:size-5",
        ICON_TINTS[tint],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function ListGroup({
  title,
  footer,
  className,
  children,
}: {
  title?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex flex-col", className)}>
      {title && <h3 className="text-title mb-1 text-label">{title}</h3>}
      <div className="[&>*+*]:border-t [&>*+*]:border-separator">{children}</div>
      {footer && <p className="mt-2 text-xs text-label-secondary">{footer}</p>}
    </section>
  );
}

export function ListRow({
  icon,
  iconTint,
  label,
  description,
  children,
  onClick,
  className,
  destructive,
}: {
  icon?: React.ReactNode;
  iconTint?: ListIconTint;
  label: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  onClick?: () => void;
  className?: string;
  destructive?: boolean;
}) {
  const Comp = onClick ? "button" : "div";
  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "flex min-h-13 w-full items-center gap-4 py-2 text-left",
        onClick && "focus-ring cursor-pointer transition-colors hover:text-brand",
        className,
      )}
    >
      {/* Tinted or not, the icon takes the same 24px slot, so every label in a group starts at one x. */}
      {icon &&
        (iconTint ? (
          <ListIcon tint={iconTint}>{icon}</ListIcon>
        ) : (
          <span className="inline-flex size-6 shrink-0 items-center justify-center text-label-secondary [&_svg]:size-4">{icon}</span>
        ))}
      <div className="min-w-0 flex-1">
        <div className={cn("text-base", destructive ? "text-danger" : "text-label")}>{label}</div>
        {description && <div className="mt-0.5 text-xs text-label-secondary">{description}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </Comp>
  );
}

# Codex — Claude Instructions

## Project

Codex is an Electron + Next.js 16 desktop app for reading and organizing books. Light and dark, modern UI. Comics are switched off for now (`COMICS_ENABLED` in `electron/shared/features.ts`).

## Design System: "Studio"

A desktop reading player in one window: flat solid planes, big grotesque titles, one accent, and the
book's cover colour filling its own page. Sidebar, page, side panel, player bar.

**Always read `conventions.md` before making any UI changes.** Tokens live in `src/app/globals.css`.

## Rules

- Never hardcode colors in class names (`white/40`, `bg-black/50`, hex, `oklch()`). Use semantic tokens from `globals.css`.
- Only use the radius scale (`rounded-xs|sm|md|lg|xl|2xl|3xl|full`). Never `rounded-[Npx]`.
- Only use the type scale. Never `text-[Npx]`.
- Centered modals use `GlassModal`; tab-like choices use `SegmentedControl`; settings use `ListGroup`.
- Pages use `Page`/`PageHeader`/`SidePanel` from `src/components/shell/page.tsx`. Nothing floats over content; everything opens in the one window.
- Icons come from `@/components/icons`.
- Animate with `motion/react` (not framer-motion); respect reduced motion.
- Prefer adapting 21st.dev components to the tokens over hand-rolling.
- Run `npx next build` to verify after changes.

## Versioning

On every commit, increment the version in `package.json` following SemVer:
- **patch** (0.1.0 → 0.1.1): bug fixes, small tweaks, styling adjustments
- **minor** (0.1.0 → 0.2.0): new features, new components, significant UI additions
- **major** (0.1.0 → 1.0.0): breaking changes, full rewrites, major architectural shifts

Also update `APP_VERSION` in `src/lib/version.ts` (drives the version badge) to match.

## Stack

- Next.js 16 (Turbopack)
- Tailwind CSS v4 (PostCSS, no tailwind.config)
- shadcn/ui (new-york style)
- Electron (main process in `electron/`)
- TypeScript strict

## Key Files

- `src/app/globals.css` — all design tokens
- `src/components/ui/` — primitives (incl. `glass-modal`, `segmented-control`, `list-group`)
- `src/components/shell/`, `src/lib/shell/` — the window: pages, navigation, the open book, the player
- `src/lib/accent.ts` — accent color definitions
- `src/lib/shortcuts.ts` — keyboard shortcut registry
- `conventions.md` — design conventions (READ BEFORE UI CHANGES)

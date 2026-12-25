# Codex design conventions: Studio

Codex looks like a reading player. Flat, solid surfaces; big grotesque titles; one accent; and the
current book's cover colour filling the page it belongs to. Everything lives in one window. Light and
dark are equals: check both.

`src/app/globals.css` holds the tokens. The rules below are what the tokens can't say.

## 1. The window

`sidebar 228 | page | side panel 296`, over a player bar 88 tall. A slim window bar sits on top.

- **One window.** Books, the wiki, Buddy, the notebook and settings are pages, reached with
  `navigate()` (`src/lib/shell/nav.ts`). Books open with `openBook()` (`src/lib/shell/reader-session.ts`).
  Nothing opens another window.
- A page is `<Page>` with an optional `bar` and `panel` (`src/components/shell/page.tsx`). Gutters are
  32px. The page title is `<PageHeader>`, once, and it scrolls away with the page.
- **Nothing floats over content.** What has to stay put while the page scrolls (a search field, tabs,
  a selection bar) goes in `bar`, which has its own height above the scroller. No sticky headers, no
  floating pills.
- The side panel is for what goes with the page: up next, tools, an index. One panel at a time. It is
  a column, so it narrows the page and never covers it. Below 1100px wide it can be hidden with the
  panel button.
- **Listening is calm.** The Listen tab opens as the text over the player bar. The chapters, the voices
  and the track are off until asked for, each remembers its own state (`listenSleeve`, `listenVoices`,
  `listenTrack`), and nothing else may open there by default or repeat what the player bar does.
- The player bar is always there: the book, play and pause, where you are, speed and sleep. It reads
  `usePlayer()`; only the reader publishes to it.

## 2. Colour

Tokens only. Never `white/40`, `bg-black/50`, hex or `oklch()` in a class name.

| Token | Use |
|---|---|
| `bg-canvas` | the page |
| `bg-surface` | the sidebar, side panels, cards on the page |
| `bg-bar` | the player bar |
| `bg-elevated` | a tile on `bg-surface` |
| `bg-popover` | menus, dialogs |
| `bg-inset` | the track of a segmented control, wells |
| `bg-fill` … `-quaternary` | controls and hover, over any plane |
| `text-label`, `-secondary`, `-tertiary` | text. `-quaternary` is for disabled and decoration, never for words to read |
| `border-separator`, `-strong` | hairlines, and only between planes of one colour |
| `bg-brand`, `text-brand`, `text-brand-fg` | the accent |
| `text-danger/success/warning/info` | status |

- **The accent means "this one" or "do this".** The current row, the current tab's underline, progress,
  and the one main button on a page. Nothing decorative.
- **The book's colour** fills a hero, the reader's sleeve or a recap card: `useBookColor(cover)` then
  `bookPlane(color)` on the container and `bg-book` (or `.book-plane`) on the plane. Text on it stays
  `text-label`; buttons on it use the `cover` variant.
- Planes are flat. No gradients, blur, glass, glow, grain or tint. No shadows except on what sits
  above the page: menus, dialogs, a dragged book.

## 3. Shape

`rounded-xs` 4 small covers, kbd · `sm` 6 covers, segments · `md` 8 rows, inputs, icon buttons · `lg`
10 cards and heroes · `xl` 12 menus · `2xl` 14 dialogs · `full` pills, avatars, the play button.
Never `rounded-[Npx]`. Main buttons are pills; rows and icon buttons are `md`.

## 4. Type

Wix Madefor Display for titles (`font-display`), Wix Madefor Text for everything else, Literata
(`font-book`) for words that come from a book: a quote, an excerpt, a definition's example.

| Class | Use |
|---|---|
| `text-large-title` | the page title |
| `text-title` | a title inside a page: a character, a dialog |
| `text-section` | a section on a page |
| `text-headline` | a card's title |
| `text-base` 15 | rows, controls, body |
| `text-sm` 14 / `text-xs` 13 / `text-2xs` 12 | notes under a row / captions / badges, the smallest |

- Never `text-[Npx]`. Numbers that change or line up are `tabular-nums`.
- Sentence case everywhere. No labels in capitals, no small label above a title.
- Say a count, a name or a place once per screen.

## 5. Spacing

A 4px grid. Row heights: 36 sidebar, 33 shelves, 42 chapters, 48 two-line panel rows, 56 the reader's
tool bar. 32 between sections of a page, 12 between a title and its content, 8 between controls.
Labels, values and icons in a list share their edges.

## 6. Controls

- `Button`: `default` (accent pill, one per page), `secondary`, `ghost`, `outline`, `cover` (on a book's
  colour), `destructive`.
- `SegmentedControl` for two to five choices of one thing. `PanelTabs` for places within a page.
  `Switch` for on and off. `Slider` for amounts. `MenuSelect` for longer lists.
- `ListGroup` and `ListRow` for settings.
- An icon alone needs a `Tooltip` and an `aria-label`. More than three unusual actions get words.
- Rows that do something are buttons, and the whole row is the target. Every control has hover, focus
  (`focus-ring`), active and disabled looks. Controls that appear on hover also appear on focus.
- **Mouse cursors come from the base layer.** Buttons, links, menu items, tabs and labels get the hand,
  text marked `select-text` gets the text cursor, everything else the arrow. Only a clickable element
  that is none of these needs `cursor-pointer`. In plain CSS use `var(--cursor-hand)`, never `pointer`,
  so the "Pointer" setting reaches it.
- A label above a control keeps at least 6px (`mt-1.5`) clear of it. In a row of facts every value sits
  on one `min-h-8` line, so text, stars and menus are level.
- In a list with read and unread rows, read ones are `text-label-secondary` with a tick on the right,
  unread ones are bright and semibold, and the current one has a filled row and a bar at its start.
- **Heat** (how much a chapter mattered to the reader, 0 to 100) is a flame and a number, `HeatMark`:
  quiet by default, `text-heat-4` and bold from `HOT` up. Only chapters already read ever show one.

## 7. Above the page

`GlassModal` for dialogs (the name stays, the look is solid). `DropdownMenu` and `ContextMenu` for
menus. The palette, dialogs and menus are the only things that cover the page. Deleting asks first and
says what goes and what stays.

**A dialog keeps one height while it is open.** Switching a tab, loading, an error or a new row never
resizes it: the body scrolls and the footer stays put. `GlassModal` does this (`height`, 560 by
default). `height="fit"` is only for short questions whose words don't change. The palette follows the
same rule. Never animate a height.

**Esc** closes the topmost thing above the page and stops there. It never closes a book or the window.
Ctrl/Cmd+W leaves the book.

## 8. Motion

Keep motion short and plain: moving screens make some readers feel sick.

- Anything bigger than a small control (a page, panel, dialog, menu, card, toast) may only **fade, for
  150ms at most**. No sliding, scaling, springs, blur or height animation.
- A small control (a switch, a tab's marker, the play button) may move, in 150ms at most.
- Hover makes text and icons brighter or leaves them alone. It never fades them or sinks them into
  the background; `text-brand-fg` belongs only on a solid colour.
- Colour changes on hover take 150ms. The equaliser may move while something plays. Nothing else moves
  by itself, and nothing waits for motion to finish.
- Use the timing tokens in `globals.css`, or `motion/react` for a fade out. Respect reduced motion.

## 9. Icons

`@/components/icons`, one set (Phosphor). Regular weight, filled when current. 18 to 20px in rows and
controls. Add an icon there, never import a pack in a component. No coloured tiles behind icons.

## 10. Words

Say what the reader gets, in plain words: "Add books", "Ask up to page 79", "Nothing here yet. Mark a
line while you read and it lands here." An empty page says how it fills and offers the button that
fills it. An error says what happened and what to do. No exclamation marks.

## 11. Rules that keep it working

1. **The reader stays mounted when you leave it while it reads aloud.** Its key handlers and page
   effects must check `readerParked()` and stand down.
2. **Opening a panel in the reader returns to the same paragraph** after the text reflows.
3. Everything about the page on screen goes through the scene engine (`electron/shared/scene`, pure and
   tested) and is written once in `components/scene/sections.tsx`.
4. **One font registry.** Every bundled typeface is declared once (family, file, weight range) and
   drives `@font-face` and the pickers. A test checks the files.
5. **No hydration branches.** Never branch rendering on `window` or `hasRpc()`; use
   `useSyncExternalStore` with a `false` server snapshot.
6. The theme has one store, `useTheme()` in `src/lib/use-app-theme.ts`. Only it writes the look onto
   `<html>`. The reader lends its paper's light or dark with `usePaper()`.
7. **Comics are out of the base version**: `COMICS_ENABLED` in `electron/shared/features.ts` is false. The
   code, the files and the records stay. Nothing in the interface mentions comics while it is false.

8. **Anything that scrolls has a solid background of its own** (`bg-canvas`, `bg-surface`, or
   `bg-inherit` from a solid parent). Without one, Windows at 100% scale redraws the text on every step
   of the scroll. `Page` and `ScrollArea` do this already.
9. **Scrolling and read-aloud never set React state per frame or per word.** They write to the DOM or go
   through `Playhead`; the reader hears of a new place once the text rests (`useScrollFlow`).
10. **A window never receives a whole book.** `book.outline` has every chapter without its text,
    `book.chapter` one chapter with it. In the main process, prefer `getChapter` to `getBook` too.

## 12. Game elements in the text

System messages, stat screens, level-ups, skills, quests and items in LitRPG novels are laid out by
`electron/shared/pipeline/game.ts` (recognising and markup, pure and tested) and styled by
`src/lib/game-elements-css.ts` (`ai-fmt-game-*`).

- The book's characters all stay, in order. The card may only add tags; punctuation it stands in
  for goes in `ai-fmt-game-mark`, hidden but still there for search, copying and read-aloud.
- One hue per kind, replaced by the rarity's hue when there is one. Everything else is mixed from
  the page's ink, so all five papers work. Only level-ups and epic or better items may glow, and only
  inwards: an outer glow shows on the edge of the page beside it.
- Bar widths are classes (`ai-fmt-game-fill-0` … `-100`): inline styles never pass the sanitizer.
- New stat names, skill fields and rarity words go in `game-words.ts`. Bump `GAME_VERSION` when the
  same text would come out differently.

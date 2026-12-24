"use client";

/** How book text is set and moves. The same store the reader uses, so an open book follows at once. */

import { useReaderSettings } from "@/app/reader/hooks/useReaderSettings";
import { ALL_FONTS } from "@/app/reader/lib/constants";
import type { PageFlow } from "@/app/reader/lib/types";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { MenuSelect } from "@/components/ui/menu-select";
import { NumberStepper } from "@/components/ui/number-stepper";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import type { ParaIndent, TextAlign } from "@shared/reader-comfort";

const FONTS = ALL_FONTS.map((f) => ({ value: f.family, label: f.name }));
const SPACING = [{ value: "1.5", label: "Tight" }, { value: "1.8", label: "Normal" }, { value: "2.1", label: "Loose" }];

export function ReadingGroup() {
  const { settings: s, updateSetting: set } = useReaderSettings();
  return (
    <ListGroup title="Reading" footer="Margins, width, paper and the reading ruler are in the Text panel while a book is open.">
      <ListRow label="Book font">
        <MenuSelect label="Book font" value={s.fontFamily} onValueChange={(v) => set("fontFamily", v)} options={FONTS} className="w-40" />
      </ListRow>
      <ListRow label="Text size">
        <NumberStepper label="Text size" value={s.fontSize} min={14} max={28} onValueChange={(v) => set("fontSize", v)} />
      </ListRow>
      <ListRow label="Line spacing">
        {/* A height set by the reader's slider may match none of the three; then none is marked. */}
        <SegmentedControl aria-label="Line spacing" value={String(s.lineHeight)} onValueChange={(v) => set("lineHeight", Number(v))} options={SPACING} />
      </ListRow>
      <ListRow label="New paragraphs">
        <SegmentedControl<ParaIndent> aria-label="New paragraphs" value={s.paraIndent} onValueChange={(v) => set("paraIndent", v)} options={[{ value: "indent", label: "Indented" }, { value: "none", label: "Spaced" }]} />
      </ListRow>
      <ListRow label="Alignment">
        <SegmentedControl<TextAlign> aria-label="Alignment" value={s.textAlign} onValueChange={(v) => set("textAlign", v)} options={[{ value: "left", label: "Left" }, { value: "justify", label: "Justified" }]} />
      </ListRow>
      <ListRow label="Hyphenation" description="Break long English words at the end of a line">
        <Switch checked={s.hyphenate} onCheckedChange={(v) => set("hyphenate", v)} aria-label="Hyphenation" />
      </ListRow>
      <ListRow label="Move through the text">
        <SegmentedControl<PageFlow> aria-label="Move through the text" value={s.pageFlow} onValueChange={(v) => set("pageFlow", v)} options={[{ value: "scroll", label: "Scroll" }, { value: "pages", label: "Pages" }]} />
      </ListRow>
      <ListRow label="Slide when turning a page">
        <Switch checked={s.animatedPageTurn} onCheckedChange={(v) => set("animatedPageTurn", v)} aria-label="Slide when turning a page" />
      </ListRow>
      <ListRow label="Light up where you are" description="The rest of the page steps back a little">
        <Switch checked={s.lyrics} onCheckedChange={(v) => set("lyrics", v)} aria-label="Light up where you are" />
      </ListRow>
      <ListRow label="Names on the page" description="Characters and places in the text open their card">
        <Switch checked={s.sceneCompanion} onCheckedChange={(v) => set("sceneCompanion", v)} aria-label="Names on the page" />
      </ListRow>
    </ListGroup>
  );
}

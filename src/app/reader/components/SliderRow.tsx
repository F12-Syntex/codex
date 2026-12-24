import { Slider } from "@/components/ui/slider";

/** Name, slider and value, for the reader's right columns. */
export function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex h-9 items-center gap-3">
      <span className="w-22 shrink-0 text-sm text-label-secondary">{label}</span>
      <Slider
        className="flex-1"
        value={[value]}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        onValueChange={([v]) => onChange(Math.round(v * 100) / 100)}
      />
      <span className="w-13 shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-label-secondary">{display}</span>
    </div>
  );
}

import { Slider } from "@/components/ui/slider";

/** Label · slider · value, for reader panels. */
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
    <div className="flex h-8 items-center gap-3">
      <span className="w-20 shrink-0 text-xs text-label-secondary">{label}</span>
      <Slider
        className="flex-1"
        value={[value]}
        min={min}
        max={max}
        step={step}
        aria-label={label}
        onValueChange={([v]) => onChange(Math.round(v * 100) / 100)}
      />
      <span className="w-13 shrink-0 whitespace-nowrap text-right text-2xs tabular-nums text-label-secondary">{display}</span>
    </div>
  );
}

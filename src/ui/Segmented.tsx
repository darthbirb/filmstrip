import { useId } from "react";

type Choice<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  label: string;
  options: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  /** A chip high, for a row of the details; a control high everywhere else. */
  size?: "control" | "chip";
  /** Across the whole width, the answers sharing it, as in a sheet. */
  fill?: boolean;
};

const SIZES = {
  control: { group: "h-control rounded-control [--pad:--spacing(1)]", option: "text-ui" },
  chip: { group: "h-chip rounded-nested [--pad:--spacing(0.75)]", option: "text-small" },
};

/**
 * A value with few enough answers to show them all, on one ground that slides to the one it is on,
 * so every answer is as wide as the widest. DESIGN.md "Shapes".
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  size = "control",
  fill = false,
}: Props<T>) {
  // Real radios, so the arrow keys move between them without the component saying how.
  const group = useId();
  const look = SIZES[size];
  const at = options.findIndex((option) => option.value === value);
  return (
    <fieldset
      className={`field relative m-0 grid shrink-0 auto-cols-fr grid-flow-col border-0 p-(--pad) ${look.group} ${fill ? "w-full" : "w-fit"}`}
    >
      <legend className="sr-only">{label}</legend>
      {at >= 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-y-(--pad) left-(--pad) rounded-badge bg-chosen transition-[translate] duration-(--motion-size) ease-out motion-reduce:transition-none"
          style={{
            width: `calc((100% - 2 * var(--pad)) / ${options.length})`,
            translate: `${at * 100}% 0`,
          }}
        />
      )}
      {options.map((option) => (
        <label
          key={option.value}
          className={`relative flex h-full cursor-default items-center justify-center whitespace-nowrap rounded-badge px-2 font-bold transition-colors duration-(--motion-quick) focus-ring-within-inset motion-reduce:transition-none ${look.option} ${option.value === value ? "text-fg" : "text-fg-mid hover:text-fg"}`}
        >
          <input
            type="radio"
            name={group}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}

import { Glyph } from "./Glyph";

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** What it shows of the whole, once something is typed: "3 of 228". */
  count?: string;
  /** Escape empties it before it does anything else. */
  empties?: boolean;
  disabled?: boolean;
};

/** A field that narrows the list under it as you type. DESIGN.md "Components". */
export function FilterField({ label, value, onChange, count, empties, disabled }: Props) {
  return (
    <div className="relative flex shrink-0">
      <label className="flex min-w-0 flex-1">
        <span className="sr-only">{label}</span>
        <Glyph
          name="search"
          className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-fg-dim text-glyph"
        />
        <input
          type="search"
          value={value}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (!empties || event.key !== "Escape" || value === "") return;
            event.preventDefault();
            onChange("");
          }}
          placeholder={label}
          // As much room as the count's own figures take.
          style={
            count ? { paddingRight: `calc(${count.length}ch + var(--spacing) * 5)` } : undefined
          }
          className={`field focus-ring-field h-control w-full min-w-0 truncate rounded-control pl-7 text-fg text-ui placeholder:text-fg-dim disabled:text-fg-dim pr-2 ${empties ? "[&::-webkit-search-cancel-button]:hidden" : ""}`}
        />
      </label>
      {count && (
        <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-fg-dim text-small tabular-nums">
          {count}
        </span>
      )}
    </div>
  );
}

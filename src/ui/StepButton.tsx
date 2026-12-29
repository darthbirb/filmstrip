import { Glyph } from "./Glyph";
import { KINDS } from "./kinds";

type Props = {
  side: "start" | "end";
  label: string;
  disabled: boolean;
  onClick: () => void;
};

/** A step along a strip, raised beside its end and level with its frames. DESIGN.md "Components". */
export function StepButton({ side, label, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`focus-ring raise mt-1.25 grid h-strip-frame w-strip-step shrink-0 place-items-center rounded-control text-glyph-bar ${KINDS.plain}`}
    >
      <Glyph name={side === "start" ? "chevronLeft" : "chevronRight"} />
    </button>
  );
}

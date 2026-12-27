import { Glyph } from "./Glyph";
import { KINDS } from "./kinds";

type Props = {
  side: "start" | "end";
  label: string;
  disabled: boolean;
  onClick: () => void;
};

/** A step along a strip, raised over its end. DESIGN.md "Components". */
export function StepButton({ side, label, disabled, onClick }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`focus-ring raise absolute top-1/2 grid h-strip-step-height w-strip-step -translate-y-1/2 place-items-center rounded-nested text-glyph ${KINDS.plain} ${side === "start" ? "left-strip-inset" : "right-strip-inset"}`}
    >
      <Glyph name={side === "start" ? "chevronLeft" : "chevronRight"} />
    </button>
  );
}

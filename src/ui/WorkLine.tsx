import { Bar } from "./Bar";
import { DismissButton } from "./DismissButton";

type Props = {
  /** What is being done. */
  what: string;
  percent: number;
  /** The whole of it, and how much is left. */
  title?: string;
  description?: string;
  /** Its ×, which stops it. */
  cancel?: { label: string; onCancel: () => void };
  /** The folded rail, which has room for the bar alone. */
  rail?: boolean;
};

/** Work under way, at the foot of navigation: what, how far, and a bar. DESIGN.md "Components". */
export function WorkLine({ what, percent, title, description, cancel, rail = false }: Props) {
  if (rail) {
    return (
      <div
        title={title}
        aria-description={description}
        className="border-line border-t-(length:--outline) px-1.5 py-2"
      >
        <Bar percent={percent} />
      </div>
    );
  }
  return (
    <div
      title={title}
      aria-description={description}
      className={`flex flex-col gap-1.75 border-line border-t-(length:--outline) px-3.5 pb-3 ${cancel ? "pt-1.5" : "pt-2.5"}`}
    >
      <span className="flex items-center gap-2 font-semibold text-fg text-ui tabular-nums">
        <span className="wrap-anywhere line-clamp-2 min-w-0 flex-1">{what}…</span>
        <span>{percent}%</span>
        {cancel && (
          <span className="-mr-1.5">
            <DismissButton label={cancel.label} onClick={cancel.onCancel} />
          </span>
        )}
      </span>
      <Bar percent={percent} />
    </div>
  );
}

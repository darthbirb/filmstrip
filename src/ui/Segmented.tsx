import { type RefObject, useId, useLayoutEffect, useRef, useState } from "react";

type Choice<T extends string> = { value: T; label: string };

type Props<T extends string> = {
  label: string;
  options: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Across the whole width, the answers sharing it, as in a sheet. */
  fill?: boolean;
  /**
   * One answer over another where its place is too narrow for the words side by side: what holds
   * it, or the `data-stack-room` round it when that is only as wide as the answers.
   */
  stacks?: boolean;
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
  fill = false,
  stacks = false,
}: Props<T>) {
  // Real radios, so the arrow keys move between them without the component saying how.
  const group = useId();
  const trough = useRef<HTMLFieldSetElement>(null);
  const stacked = useStacked(trough, stacks);
  const at = options.findIndex((option) => option.value === value);
  const part = `calc((100% - 2 * var(--pad)) / ${options.length})`;
  return (
    <fieldset
      ref={trough}
      className={`field relative m-0 grid shrink-0 rounded-control border-0 p-(--pad) [--pad:--spacing(1)] ${stacked ? "auto-rows-[calc(var(--spacing-control)-2*var(--pad))]" : "h-control auto-cols-fr grid-flow-col"} ${fill ? "w-full" : "w-fit"}`}
    >
      <legend className="sr-only">{label}</legend>
      {at >= 0 && (
        <span
          aria-hidden="true"
          className={`absolute rounded-badge bg-chosen transition-[translate] duration-(--motion-size) ease-out motion-reduce:transition-none ${stacked ? "inset-x-(--pad) top-(--pad)" : "inset-y-(--pad) left-(--pad)"}`}
          style={
            stacked
              ? { height: part, translate: `0 ${at * 100}%` }
              : { width: part, translate: `${at * 100}% 0` }
          }
        />
      )}
      {options.map((option) => (
        <label
          key={option.value}
          className={`relative flex h-full cursor-default items-center justify-center whitespace-nowrap rounded-badge font-bold text-ui transition-colors duration-(--motion-quick) focus-ring-within-inset motion-reduce:transition-none ${stacks ? "px-3.25" : "px-2"} ${option.value === value ? "text-fg" : "text-fg-mid hover:text-fg"}`}
        >
          <input
            type="radio"
            name={group}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          <span data-words className="shrink-0">
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Whether the answers side by side, each as wide as the widest, are wider than what holds them. */
function useStacked(trough: RefObject<HTMLElement | null>, stacks: boolean) {
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const element = trough.current;
    const place = element?.closest("[data-stack-room]") ?? element?.parentElement;
    if (!stacks || !element || !place) return;
    const px = (length: string) => Number.parseFloat(length) || 0;
    const measure = () => {
      const words = [...element.querySelectorAll<HTMLElement>("[data-words]")];
      const answer = words[0]?.parentElement;
      if (!answer || place.clientWidth === 0) return;
      const { paddingLeft, paddingRight } = getComputedStyle(answer);
      const widest = Math.max(...words.map((one) => one.getBoundingClientRect().width));
      const across = words.length * (widest + px(paddingLeft) + px(paddingRight));
      setStacked(across + 2 * px(getComputedStyle(element).paddingLeft) > place.clientWidth);
    };
    measure();
    void document.fonts.ready.then(measure);
    const observer = new ResizeObserver(measure);
    observer.observe(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [trough, stacks]);
  return stacked;
}

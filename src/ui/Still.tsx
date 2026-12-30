import type { CSSProperties, ReactNode } from "react";

type Props = {
  /** The anchor name it carries for what opens from the button in it. */
  anchor?: string;
  /** On a plate, whose controls fill its height. */
  tall?: boolean;
  children: ReactNode;
};

/**
 * A box round a raised button that keeps still while the button lifts and goes down, for what opens
 * from it to stand against: an anchor is followed through its transform. DECISIONS.md "The look".
 */
export function Still({ anchor, tall = false, children }: Props) {
  return (
    <div
      data-still
      style={{ anchorName: anchor } as CSSProperties}
      className={`flex max-w-full shrink-0 items-center ${tall ? "h-full" : ""}`}
    >
      {children}
    </div>
  );
}

/** Names the still box round a button, or an element with none, as an anchor; returns the undoing. */
export function anchorTo(element: HTMLElement, name: string) {
  const parent = element.parentElement;
  const still = parent?.matches("[data-still]") ? parent : element;
  // The box can already carry a name, for its own button's menu.
  const names = () => still.style.getPropertyValue("anchor-name").split(/,\s*/).filter(Boolean);
  still.style.setProperty("anchor-name", [...names(), name].join(", "));
  return () => {
    const rest = names().filter((one) => one !== name);
    if (rest.length === 0) still.style.removeProperty("anchor-name");
    else still.style.setProperty("anchor-name", rest.join(", "));
  };
}

/**
 * Where an element stands at rest, whatever its lift or press has moved it by just now, or the bar
 * it is in as that slides in over a picture.
 */
export function restingBox(element: HTMLElement) {
  const box = element.getBoundingClientRect();
  const { e, f } = new DOMMatrixReadOnly(getComputedStyle(element).transform);
  const bar = element.closest<HTMLElement>("[data-bars]");
  const over = bar?.offsetParent?.getBoundingClientRect();
  const slid = bar && over ? bar.getBoundingClientRect().top - over.top - bar.offsetTop : 0;
  return new DOMRect(box.x - e, box.y - f - slid, box.width, box.height);
}

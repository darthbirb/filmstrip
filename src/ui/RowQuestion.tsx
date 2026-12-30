import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

import { Button } from "./Button";
import { nearest } from "./Notice";
import { PushDown } from "./PushDown";
import { UNDER_ROW } from "./surface";

type Props = {
  /** The question, the terms it names in `Term`. */
  children: ReactNode;
  /** The answer that acts, which comes after Cancel. */
  answer: ReactNode;
  onCancel: () => void;
  /** More than a sentence or two, so its answers stand under it however wide the row is. */
  long?: boolean;
};

/** What a question names, set apart from its words. */
export const Term = ({ children }: { children: ReactNode }) => (
  <span className="font-extrabold text-fg">{children}</span>
);

/**
 * A question on the row it is about, under a line across the row: the question, then Cancel, which
 * has the keyboard, and the answer that acts. A group named by its words, so they are read out as
 * the keyboard comes to Cancel. DESIGN.md "Components".
 */
export function RowQuestion({ children, answer, onCancel, long = false }: Props) {
  const said = useId();
  const asked = useRef<HTMLFieldSetElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // What had the focus has just gone, so it goes to the answer that keeps, in sight as the row grows.
  useLayoutEffect(() => {
    if (cancel.current) {
      // In a dialog not shown yet nothing takes the focus; showModal() gives it to what has this.
      cancel.current.autofocus = true;
      cancel.current.focus({ preventScroll: true });
    }
    const growing = asked.current?.parentElement;
    if (!growing) return;
    const observer = new ResizeObserver(() => {
      nearest(asked.current);
      nearest(cancel.current);
    });
    observer.observe(growing);
    return () => observer.disconnect();
  }, []);
  return (
    <PushDown open arrives>
      <fieldset
        ref={asked}
        aria-labelledby={said}
        data-asked
        className={`flex min-w-0 flex-wrap items-center gap-x-5.75 gap-y-2.75 [&_button]:scroll-my-3 ${UNDER_ROW}`}
      >
        <p
          id={said}
          className={`wrap-anywhere m-0 min-w-0 flex-1 text-pretty font-semibold text-fg text-ui ${long ? "basis-full" : "basis-60"}`}
        >
          {children}
        </p>
        <span className="ml-auto flex max-w-full flex-wrap justify-end gap-2.25">
          <Button wraps ref={cancel} onClick={onCancel}>
            Cancel
          </Button>
          {answer}
        </span>
      </fieldset>
    </PushDown>
  );
}

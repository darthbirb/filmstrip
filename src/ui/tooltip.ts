import type { SyntheticEvent } from "react";

/** A key as it is written everywhere, as Windows' menus write it. DESIGN.md "Words". */
export type Key =
  | "Esc"
  | "Delete"
  | "F2"
  | "F11"
  | "Tab"
  | "Space"
  | ","
  | "."
  | "M"
  | "Ctrl+A"
  | "Ctrl+C"
  | "Ctrl+Shift+C"
  | "Ctrl+V"
  | "Ctrl+Z"
  | "Ctrl+Y";

/** The key that would do what this button does if it were pressed now, or none. */
export type AskKey = (button: HTMLElement) => Key | null;

export function withKey(label: string, key: Key | null) {
  return key ? `${label} · ${key}` : label;
}

/** A key as `aria-keyshortcuts` names it. */
export function spokenKey(key: Key) {
  return key.replace("Ctrl", "Control").replace("Esc", "Escape");
}

/**
 * A button's tooltip, its key asked for as the pointer or the focus comes to it. Written straight
 * to the element: the browser reads the title in the same event, before a render would land.
 */
export function tooltip(label: string | undefined, ask?: AskKey) {
  if (!ask || label === undefined) return { title: label };
  const asked = ({ currentTarget }: SyntheticEvent<HTMLElement>) => {
    const title = withKey(label, ask(currentTarget));
    if (currentTarget.title !== title) currentTarget.title = title;
  };
  return { title: label, onPointerEnter: asked, onPointerMove: asked, onFocus: asked };
}

/** The whole of a line that ends in an ellipsis, as its tooltip only while it is cut. */
export function wholeWhenCut(whole: string) {
  return {
    onPointerEnter: ({ currentTarget }: SyntheticEvent<HTMLElement>) => {
      if (currentTarget.scrollWidth > currentTarget.clientWidth) currentTarget.title = whole;
      else currentTarget.removeAttribute("title");
    },
    onPointerLeave: ({ currentTarget }: SyntheticEvent<HTMLElement>) =>
      currentTarget.removeAttribute("title"),
  };
}

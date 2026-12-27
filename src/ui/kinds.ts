/** What a button does, as the colour that fills it. DESIGN.md "Colors". */
export type Kind = "plain" | "add" | "favourite" | "tag" | "move" | "danger";

export const KINDS: Record<Kind, string> = {
  plain:
    "bg-raised text-fg enabled:hover:ground-lit enabled:aria-expanded:ground-lit enabled:aria-pressed:ground-lit",
  add: "act-add",
  favourite: "act-favourite",
  tag: "act-tag",
  move: "act-move",
  danger: "act-danger",
};

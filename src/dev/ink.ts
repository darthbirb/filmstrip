import { contrast, type Rgb } from "../lib/contrast";

// For tests: how well what is drawn can be read, by the colours the browser paints.

const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

/** A colour as the browser paints it, read back from one canvas pixel. */
export function painted(colour: string): Rgb {
  if (!context) throw new Error("no 2d canvas");
  context.fillStyle = colour;
  context.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
  return [red, green, blue];
}

/** A colour role as an element's computed colour writes it, in the theme in force. */
export function colour(role: string) {
  const probe = document.createElement("span");
  probe.style.color = `var(--color-${role})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

/** The nearest ground behind an element, its own included. */
export function groundOf(element: Element) {
  let at: Element | null = element;
  while (at && getComputedStyle(at).backgroundColor === "rgba(0, 0, 0, 0)") at = at.parentElement;
  return getComputedStyle(at ?? document.body).backgroundColor;
}

/** Every word under 4.5:1 and every glyph under 3:1 in sight inside `within`, with its ratio. */
export function faint(within: Element) {
  return [within, ...within.querySelectorAll("*")]
    .filter((one) =>
      [...one.childNodes].some((node) => node.nodeType === 3 && node.nodeValue?.trim()),
    )
    .filter((one) => !one.closest("[inert], .sr-only"))
    .filter((one) => one.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
    .flatMap((one) => {
      const ratio = contrast(painted(getComputedStyle(one).color), painted(groundOf(one)));
      const least = one.matches(".glyph") ? 3 : 4.5;
      return ratio < least ? [`${one.textContent?.slice(0, 30)}: ${ratio.toFixed(2)}`] : [];
    });
}

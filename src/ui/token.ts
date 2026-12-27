/** A token's length in pixels, at the size the text is now, as an element has it or the root does. */
export function inPixels(token: string, element: Element = document.documentElement) {
  const root = getComputedStyle(document.documentElement);
  const value = getComputedStyle(element).getPropertyValue(token).trim();
  return Number.parseFloat(value) * (value.endsWith("rem") ? Number.parseFloat(root.fontSize) : 1);
}

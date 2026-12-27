/** A token's length in pixels, at the size the text is now. */
export function inPixels(token: string) {
  const root = getComputedStyle(document.documentElement);
  const value = root.getPropertyValue(token).trim();
  return Number.parseFloat(value) * (value.endsWith("rem") ? Number.parseFloat(root.fontSize) : 1);
}

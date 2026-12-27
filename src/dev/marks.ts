/** What stands on a tile, by name: its box, then everything its button draws over the picture. */
export function marksOn(tile: HTMLElement): [string, DOMRect][] {
  const box = tile.parentElement?.querySelector("input + [aria-hidden]");
  const drawn = [...tile.children].filter(
    (one) => one.tagName !== "IMG" && getComputedStyle(one).visibility === "visible",
  );
  const named = drawn.flatMap((one): [string, Element][] => {
    const icon = one.querySelector("[data-icon]")?.getAttribute("data-icon");
    if (one.matches("[data-scrub-track]")) return [["line", one]];
    if (one.matches("[data-length]")) return [["length", one]];
    if (icon === "star") return [["star", one]];
    if (icon === "view" || icon === "eye") return [["eye", one]];
    // The words where there is no picture stand in a box as tall as the tile.
    if (icon === "image") return [...one.children].map((part) => ["none", part]);
    return [["note", one]];
  });
  return [...(box ? [["box", box] as [string, Element]] : []), ...named].map(([name, one]) => [
    name,
    one.getBoundingClientRect(),
  ]);
}

/** Each two marks that touch, and each that leaves the tile, unless the tile is smaller than it. */
export function crowded(tile: HTMLElement): string[] {
  const marks = marksOn(tile);
  const edge = tile.getBoundingClientRect();
  const by = 0.1;
  return marks.flatMap(([name, one], index) => {
    const out =
      (one.width <= edge.width && (one.left < edge.left - by || one.right > edge.right + by)) ||
      (one.height <= edge.height && (one.top < edge.top - by || one.bottom > edge.bottom + by));
    const over = marks
      .slice(index + 1)
      .filter(
        ([other, two]) =>
          !(name === "none" && other === "none") &&
          one.right > two.left + by &&
          two.right > one.left + by &&
          one.bottom > two.top + by &&
          two.bottom > one.top + by,
      );
    return [...(out ? [`${name} is cut`] : []), ...over.map(([other]) => `${name} on ${other}`)];
  });
}

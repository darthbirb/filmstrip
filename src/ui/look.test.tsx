import { afterEach, expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { Band } from "./Band";
import { Button } from "./Button";
import { Checkbox } from "./Checkbox";
import { SelectBox } from "./SelectBox";
import { TILE_FRAME, TileFace } from "./TileFace";
import { Tree } from "./Tree";
import { markSizes, tileFit } from "./tile-fit";

// A colour says what kind of act something is, in every theme. DESIGN.md "Colors".

const none = () => undefined;
const PATH = String.raw`D:\Pictures\Cairo`;
const THEMES = ["dark", "light", "black"];

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

/** A colour token as an element's computed colour writes it. */
function computed(role: string) {
  const probe = document.createElement("span");
  probe.style.color = `var(--color-${role})`;
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
}

test("the row you are in is a lighter grey in heavier type, with no colour", async () => {
  const row = { level: 1, expandable: false, glyph: "folder" } as const;
  const screen = await render(
    <Tree
      label="Folders"
      rows={[
        { ...row, id: "1", label: "Cairo" },
        { ...row, id: "2", label: "Lisbon" },
      ]}
      selectedId="1"
      onSelect={none}
      onExpand={none}
      onCollapse={none}
    />,
  );
  const cairo = screen.getByRole("treeitem", { name: "Cairo" }).element();
  const lisbon = screen.getByRole("treeitem", { name: "Lisbon" }).element();
  expect(getComputedStyle(cairo).fontWeight).toBe("800");
  expect(getComputedStyle(lisbon).fontWeight).toBe("600");
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    await expect
      .poll(() => getComputedStyle(cairo).backgroundColor, { message: theme })
      .toBe(computed("chosen"));
  }
});

test("what is ticked is blue, and the picture the pane shows is orange", async () => {
  const screen = await render(
    <>
      <SelectBox label="Select" checked shown at={{ top: 8, left: 8 }} onClick={none} />
      <Checkbox label="Move Without Asking" checked onChange={none} />
      <button type="button" aria-label="Tile" className={TILE_FRAME} style={{ height: 120 }}>
        <TileFace
          current
          fit={tileFit({ width: 240, height: 120, current: true, starred: false }, markSizes())}
        />
      </button>
    </>,
  );
  const ground = (element: Element | null | undefined) =>
    getComputedStyle(element as Element).backgroundColor;
  const boxes = screen.getByRole("checkbox").elements();
  expect(boxes).toHaveLength(2);
  const tile = screen.getByRole("button", { name: "Tile" }).element();
  const plate = tile.querySelector("[data-icon=eye]")?.parentElement;
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    for (const box of boxes) {
      expect(ground(box.nextElementSibling), theme).toBe(computed("move"));
    }
    expect(ground(plate), theme).toBe(computed("in-pane"));
  }
});

test("words are Archivo in the weight of what they are, and a path alone is Plex Mono", async () => {
  const screen = await render(
    <>
      <p className="text-ui">prose</p>
      <Button onClick={none}>Add Source…</Button>
      <Band sentence="Could not open Cairo." path={PATH} onDismiss={none} />
    </>,
  );
  const styleOf = (words: string) => getComputedStyle(screen.getByText(words).element());
  expect(styleOf("prose").fontWeight).toBe("500");
  expect(styleOf("Add Source…").fontWeight).toBe("700");
  for (const words of ["prose", "Add Source…", "Could not open Cairo."]) {
    expect(styleOf(words).fontFamily, words).toMatch(/^"?Archivo/);
  }
  const path = styleOf(PATH);
  expect(path.fontFamily).toMatch(/^"?IBM Plex Mono/);
  expect(path.fontWeight).toBe("400");
});

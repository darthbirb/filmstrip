import { afterEach, beforeEach, expect, test } from "vitest";
import { type Locator, page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { LIST_ROW } from "../ui/Banner";
import { PlaceButton } from "../ui/PlaceButton";
import { MoreButton, TermRow } from "../ui/TermTable";
import { resetFolderDetail, setBandOpen } from "./grid/folder-detail";
import { GridHeader } from "./grid/GridHeader";
import { loadIndex, resetIndex } from "./navigation/index-store";
import { setPlace } from "./place";
import { SearchField } from "./search/SearchField";
import { ShowInExplorer } from "./undo/ReportBanner";

// The greys are opaque, so a control that takes its row's own grey shows nothing. DESIGN.md "Colors".

const none = () => undefined;
const THEMES = ["dark", "light", "black"];

beforeEach(async () => {
  await page.viewport(1200, 800);
  resetFolderDetail();
  resetIndex();
  await loadIndex();
});

afterEach(() => {
  delete document.documentElement.dataset.theme;
  setBandOpen(false);
});

const CLEAR = "rgba(0, 0, 0, 0)";
const own = (element: Element) => getComputedStyle(element).backgroundColor;

/** What an element stands on: the nearest ground behind it. */
function under(element: Element) {
  let at = element.parentElement;
  while (at && own(at) === CLEAR) at = at.parentElement;
  return at ? own(at) : CLEAR;
}

const settled = () =>
  Promise.all(document.getAnimations().map((animation) => animation.finished.catch(none)));

/** Under the pointer, in every theme, the control, or what lights for it, has a ground of its own. */
async function expectGround(control: Locator, lit?: Element) {
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    await userEvent.hover(control);
    const element = lit ?? control.element();
    await expect.poll(() => element.matches(":hover")).toBe(true);
    await settled();
    expect(own(element), `${theme}: a ground`).not.toBe(CLEAR);
    expect(own(element), `${theme}: its own ground`).not.toBe(under(element));
  }
}

test("over a folder's header, a step back and the … step show under the pointer in place of the header", async () => {
  setPlace({
    kind: "folder",
    sourceId: 1,
    path: [
      { id: 1, title: "Pictures" },
      { id: 4, title: "Trips" },
      { id: 6, title: "Cairo" },
    ],
  });
  const screen = await render(
    <div className="flex h-toolbar bg-panel" style={{ width: "32rem" }}>
      <GridHeader />
    </div>,
  );
  const above = screen.getByRole("button", { name: "Folders Above" });
  const trips = screen.getByRole("button", { name: "Trips", exact: true });
  await expect.element(above).toBeVisible();
  const header = above.element().closest("[data-place-header]") as Element;
  await expectGround(screen.getByText("Cairo", { exact: true }).first(), header);
  await expectGround(trips);
  expect(own(header)).toBe(CLEAR);
  await expectGround(above);
  expect(own(header)).toBe(CLEAR);

  // Its details open light nothing by themselves: the grey is the pointer's alone.
  await userEvent.hover(document.documentElement, { position: { x: 600, y: 700 } });
  setBandOpen(true);
  await expect
    .element(screen.getByRole("button", { name: "Details" }))
    .toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => own(header)).toBe(CLEAR);
});

test("a term's ⋯ and a list row's way to look show on their lit rows", async () => {
  const screen = await render(
    <div className="bg-panel" style={{ width: "30rem" }}>
      <TermRow
        name="dawn"
        files={4}
        folders={2}
        more={<MoreButton label="More for dawn" open={false} onOpen={none} />}
      />
      <TermRow
        name="dusk"
        files={4}
        folders={2}
        more={<MoreButton label="More for dusk" open onOpen={none} />}
      />
      <div className={LIST_ROW} data-testid="row">
        <ShowInExplorer name="sphinx.jpg" onClick={none} />
      </div>
    </div>,
  );
  const look = screen.getByRole("button", { name: "Show sphinx.jpg in Explorer" });
  await expectGround(look);
  expect(under(look.element()), "the row is lit").toBe(own(screen.getByTestId("row").element()));
  await expectGround(screen.getByRole("button", { name: "More for dawn" }));

  // Open, the row stays lit with the pointer away.
  const open = screen.getByRole("button", { name: "More for dusk" }).element();
  await userEvent.unhover(look);
  await settled();
  expect(own(open)).not.toBe(under(open));
});

test("a folder button in each state and the search field change under the pointer", async () => {
  const screen = await render(
    <div className="flex flex-col bg-panel" style={{ width: "20rem" }}>
      <PlaceButton label="Cairo" onClick={none} />
      <PlaceButton label="Choose Folder…" empty onClick={none} />
      <PlaceButton label="Luxor" broken onClick={none} />
      <div className="flex h-bar-field">
        <SearchField />
      </div>
    </div>,
  );
  const field = screen.getByRole("combobox", { name: "Search" }).element();
  const frame = field.closest(".cursor-text") as Element;
  const controls = [...screen.getByRole("button").elements(), frame];
  for (const theme of THEMES) {
    document.documentElement.dataset.theme = theme;
    for (const control of controls) {
      await userEvent.unhover(control);
      await settled();
      const rest = own(control);
      await userEvent.hover(control);
      await expect.poll(() => control.matches(":hover")).toBe(true);
      await settled();
      expect(own(control), `${theme}: ${control.textContent}`).not.toBe(rest);
      expect(own(control), `${theme}: ${control.textContent}`).not.toBe(under(control));
    }
  }
});

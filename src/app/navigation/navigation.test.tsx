import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kindsAdded } from "../../dev/kinds-added";
import { recording } from "../../dev/recording";
import type { Progress } from "../../ipc/bindings/Progress";
import { removeDestinationKey, setDestinationKey } from "../../ipc/commands";
import { getPlace, setPlace } from "../place";
import { Breadcrumb } from "./Breadcrumb";
import { getIndex, loadIndex, resetIndex, startIndex } from "./index-store";
import { Navigation } from "./Navigation";
import { openFolders } from "./open-folders";
import { getRefused, setRefused } from "./refusal-store";

// Against the dev mock: Pictures holds People and Trips › Cairo; Incoming is a sorting source
// holding three items; Archive cannot be reached.
const titles = () => {
  const place = getPlace();
  return place?.kind === "folder" ? place.path.map((crumb) => crumb.title) : place?.kind;
};

const IDLE: Progress = {
  phase: "idle",
  pending: 0,
  running: 0,
  failed: 0,
  completed: 0,
  copies: [],
  exports: [],
  moves: [],
  deletes: [],
  walks: 0,
  walkedSource: null,
  thumbed: [],
};

beforeEach(async () => {
  resetIndex();
  setPlace(null);
  setRefused(null);
  await loadIndex();
});

test("shows the Sorting Box with its count, every library source, and the Trash", async () => {
  const screen = await render(<Navigation />);
  await expect
    .element(screen.getByRole("treeitem", { name: "Sorting Box 3 waiting" }))
    .toBeVisible();
  await expect.element(screen.getByRole("treeitem", { name: "Pictures" })).toBeVisible();
  await expect.element(screen.getByRole("treeitem", { name: "Archive offline" })).toBeVisible();
  await expect.element(screen.getByRole("treeitem", { name: "Trash" })).toBeVisible();
});

test("the app's own two places sit together at the top, and each source heads its folders under them", async () => {
  const screen = await render(<Navigation />);
  await expect.element(screen.getByRole("treeitem", { name: "Trash" })).toBeVisible();
  const order = screen
    .getByRole("treeitem")
    .elements()
    .map((item) => item.querySelector(".truncate")?.textContent);
  expect(order).toEqual(["Sorting Box", "Trash", "Pictures", "Archive"]);
  const headings = [...document.querySelectorAll("[data-heading]")];
  expect(headings.map((one) => one.querySelector(".truncate")?.textContent)).toEqual([
    "Pictures",
    "Archive",
  ]);
});

test("a source opens in place, and choosing a folder goes there", async () => {
  const screen = await render(<Navigation />);
  const row = (name: string) => screen.getByRole("treeitem", { name });
  await expect.poll(() => row("Pictures").element().getAttribute("aria-expanded")).toBe("false");

  await row("Pictures").click();
  await userEvent.keyboard("{ArrowRight}");
  await row("Trips").click();
  expect(titles()).toEqual(["Pictures", "Trips"]);
  await userEvent.keyboard("{ArrowRight}");
  await row("Cairo").click();
  expect(titles()).toEqual(["Pictures", "Trips", "Cairo"]);
  await expect.element(row("Cairo")).toHaveAttribute("aria-selected", "true");

  await row("Sorting Box 3 waiting").click();
  expect(titles()).toBe("sorting");
});

test("a folder open inside another keeps its rows when background work goes quiet", async () => {
  await startIndex();
  const screen = await render(<Navigation />);
  const row = (name: string) => screen.getByRole("treeitem", { name });
  await row("Pictures").click();
  await userEvent.keyboard("{ArrowRight}");
  await row("Trips").click();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(row("Cairo")).toBeVisible();

  const before = getIndex();
  await emit("job-progress", { ...IDLE, phase: "walking", walks: 1 });
  await emit("job-progress", IDLE);
  await expect.poll(() => getIndex() !== before).toBe(true);
  await screen.rerender(<Navigation />);
  await expect.element(row("Trips")).toHaveAttribute("aria-expanded", "true");
  expect(row("Cairo").query()).not.toBeNull();
});

test("progress reads the library again only once the work goes quiet", async () => {
  await startIndex();
  await recording(async (calls) => {
    const reads = () => calls.filter(([cmd]) => cmd === "list_sources").length;
    await emit("job-progress", { ...IDLE, phase: "walking", walks: 1 });
    await emit("job-progress", { ...IDLE, phase: "walking", walks: 1, completed: 1 });
    await emit("job-progress", { ...IDLE, phase: "working", pending: 1, completed: 2 });
    expect(reads()).toBe(0);
    await emit("job-progress", { ...IDLE, completed: 2 });
    await expect.poll(reads).toBeGreaterThan(0);
  });
});

test("a row is its name alone, a key bound to its folder or not; the Sorting Box counts what waits", async () => {
  await setDestinationKey("2", 6);
  await loadIndex();
  openFolders([1, 4]);
  const screen = await render(<Navigation />);
  await expect.element(screen.getByRole("treeitem", { name: "Cairo" })).toBeVisible();
  const said = (row: Element) =>
    [...row.querySelectorAll(":scope > span:not([aria-hidden])")]
      .filter((part) => !part.querySelector("[data-icon]") && !part.matches("[data-icon]"))
      .map((part) => part.textContent);
  const rows = screen.getByRole("treeitem").elements();
  expect(rows.map(said)).toEqual([
    ["Sorting Box", "3"],
    ["Trash"],
    ["Pictures"],
    ["People"],
    ["Trips"],
    ["Cairo"],
    ["Archive", "offline"],
  ]);
  await removeDestinationKey("2");
});

test("the breadcrumb goes back up to any folder on the path", async () => {
  setPlace({
    kind: "folder",
    sourceId: 1,
    path: [
      { id: 1, title: "Pictures" },
      { id: 4, title: "Trips" },
      { id: 6, title: "Cairo" },
    ],
  });
  const screen = await render(<Breadcrumb />);
  await expect.element(screen.getByText("Cairo")).toHaveAttribute("aria-current", "location");

  await screen.getByRole("button", { name: "Pictures" }).click();
  expect(titles()).toEqual(["Pictures"]);
});

test("the Sorting Box's way in is its row's menu, and the tree holds nothing else to tab to", async () => {
  const screen = await render(
    <>
      <Navigation />
      <button type="button">After</button>
    </>,
  );
  const row = screen.getByRole("treeitem", { name: "Sorting Box 3 waiting" });
  await expect.element(row).toBeVisible();

  const tree = screen.getByRole("tree").element();
  const stops = tree.querySelectorAll<HTMLElement>("button, input, a[href], [tabindex='0']");
  expect(stops).toHaveLength(1);
  stops[0]?.focus();
  await userEvent.tab();
  await expect.element(screen.getByRole("button", { name: "After" })).toHaveFocus();

  (row.element() as HTMLElement).focus();
  await userEvent.keyboard("{Shift>}{F10}{/Shift}");
  const add = screen.getByRole("menuitem", { name: "Add Sorting Source…" });
  await expect.element(add).toBeVisible();
  expect(await kindsAdded(() => add.click())).toEqual(["sorting"]);
});

test("a refused folder says so and changes nothing, and a second refusal replaces the first", async () => {
  const screen = await render(<Navigation />);
  await expect.element(screen.getByRole("treeitem", { name: "Pictures" })).toBeVisible();

  setRefused({ why: "inside", clash: "Pictures", path: "C:UsersadaPicturesTrips" });
  expect(getRefused()?.why).toBe("inside");
  // The tree is exactly as it was: nothing added, and nothing selected on the person's behalf.
  expect(screen.getByRole("treeitem").elements().length).toBe(4);

  setRefused({ why: "appFolder", clash: null, path: "D:Filmstrip\thumbs" });
  expect(getRefused()?.why).toBe("appFolder");
});

// This one replaces the dev mock, so it stays last.
test("with no sources at all, the app's own places stand quiet over where the folders will be", async () => {
  mockIPC((command) => (command === "list_sources" ? [] : undefined), { shouldMockEvents: true });
  resetIndex();
  await loadIndex();
  const screen = await render(<Navigation />);

  await expect.element(screen.getByText("The folders you add are listed here.")).toBeVisible();
  const rows = screen.getByRole("treeitem").elements();
  expect(rows.map((row) => [row.getAttribute("aria-label"), row.ariaDisabled])).toEqual([
    ["Sorting Box", "true"],
    ["Trash", "true"],
  ]);
  // The grid has the ways in, and navigation does not repeat them.
  expect(screen.getByRole("button").elements()).toHaveLength(0);
});

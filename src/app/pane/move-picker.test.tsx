import { beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { recording } from "../../dev/recording";
import { withoutGlyphs } from "../../dev/words";
import type { ItemDetail } from "../../ipc/bindings/ItemDetail";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import {
  createFolder,
  folderItems,
  itemDetail,
  listSources,
  renameItem,
  undoLast,
} from "../../ipc/commands";
import { Foot } from "../navigation/Foot";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { updatePreferences } from "../preferences";
import { ReportBanner } from "../undo/ReportBanner";
import { showReport } from "../undo/report-store";
import { Actions } from "./Actions";
import { MovePickerHost, openMovePicker } from "./move-picker";

// Against the dev mock: Pictures (1) holds cover.jpg, People (5) and Trips (4) › Cairo (6),
// and Cairo holds felucca.mp4, pyramid.jpg and sphinx.jpg.

beforeEach(async () => {
  while (await undoLast()) {}
  openMovePicker(null);
  setNews(null);
  showReport(null);
  updatePreferences({ recent: [] });
  resetIndex();
  await loadIndex();
});

async function inCairo(name: string) {
  const row = (await folderItems(6)).find((item) => item.diskName === name);
  if (!row) throw new Error(`the mock has no ${name} in Cairo`);
  return (await itemDetail(row.id)) as ItemDetail;
}

/** Each place listed, as its name and the words at its end after a dot. */
function rows(within: Element) {
  return [...within.querySelectorAll('[data-rows] [role="option"]')].map((row) => {
    const name = row.querySelector(".truncate")?.textContent ?? "";
    const detail = row.querySelector(".whitespace-nowrap")?.textContent;
    return detail ? `${name} · ${detail}` : name;
  });
}

function Harness({ item }: { item: ItemDetail }) {
  return (
    <div className="w-dialog">
      <ReportBanner />
      <Actions item={item} />
      <MovePickerHost />
      <Foot />
    </div>
  );
}

test("Move to… opens the tree down to the file's folder, which cannot be picked", async () => {
  const screen = await render(<Harness item={await inCairo("pyramid.jpg")} />);
  await screen.getByRole("button", { name: "Move to…" }).click();
  const picker = screen.getByRole("dialog", { name: "Move to" });
  await expect.element(picker.getByRole("combobox")).toHaveFocus();

  await expect.element(picker.getByRole("option", { name: /^People/ })).toBeVisible();
  expect(rows(picker.element())).toEqual([
    "Pictures",
    "People",
    "Trips",
    "Cairo · current",
    "Archive · offline",
    "Sorting Box",
  ]);
  const cairo = picker.getByRole("option", { name: /^Cairo/ });
  await expect.element(cairo).toHaveAttribute("aria-disabled", "true");
});

test("with several sorting sources the Sorting Box's rows, and its folders' parents, name the source", async () => {
  const every = await listSources();
  const incoming = every.find((source) => source.kind === "sorting");
  if (!incoming) throw new Error("the mock has no sorting source");
  const cards = { ...incoming, id: 9, title: "Cards", root: "E:\\Cards", rootFolderId: 99 };
  await createFolder(incoming.rootFolderId, "Day 2");
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness item={await inCairo("pyramid.jpg")} />);
      await screen.getByRole("button", { name: "Move to…" }).click();
      const picker = screen.getByRole("dialog", { name: "Move to" });
      await expect.element(picker.getByRole("option", { name: /^Sorting Box/ })).toBeVisible();
      expect(rows(picker.element()).at(-1)).toBe("Sorting Box · Incoming");

      await picker.getByRole("combobox").fill("sort");
      expect(rows(picker.element())).toEqual(["Sorting Box · Incoming"]);
      await picker.getByRole("combobox").fill("day");
      expect(rows(picker.element())).toEqual(["Day 2 · Sorting Box · Incoming"]);
    },
    (cmd) => (cmd === "list_sources" ? [...every, cards] : undefined),
  );
});

test("the sources come as navigation lists them, whatever their titles, the sorting ones last", async () => {
  const [pictures, incoming] = await listSources();
  if (!pictures || !incoming) throw new Error("the mock has neither source");
  const more = (id: number, title: string, kind: SourceSummary["kind"]) => ({
    ...pictures,
    ...{ id, title, kind, root: `E:\\${title}`, rootFolderId: id, reachable: true },
  });
  const albums = more(98, "Albums", "library");
  const cards = more(99, "Cards", "sorting");
  // As the database lists them, by title: the Sorting Box goes by its own folder's.
  const folders = [albums, cards, incoming, pictures].map((one) => ({
    ...{ id: one.rootFolderId, parentId: null, sourceId: one.id, title: one.title },
    ...{ itemCount: 0, allCount: 0 },
  }));
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness item={await inCairo("pyramid.jpg")} />);
      await screen.getByRole("button", { name: "Move to…" }).click();
      const picker = screen.getByRole("dialog", { name: "Move to" });
      await expect.element(picker.getByRole("option", { name: "Albums" })).toBeVisible();
      expect(rows(picker.element())).toEqual([
        "Pictures",
        "Albums",
        "Sorting Box · Incoming",
        "Sorting Box · Cards",
      ]);
      const lit = picker.getByRole("option", { selected: true }).element().textContent;
      expect(withoutGlyphs(lit), "for Enter alone").toBe("Pictures");

      await picker.getByRole("combobox").fill("s");
      expect(rows(picker.element()), "and what the filter finds is in that order").toEqual([
        "Pictures",
        "Albums",
        "Sorting Box · Incoming",
        "Sorting Box · Cards",
      ]);
      await userEvent.keyboard("{Escape}");
    },
    (cmd) =>
      cmd === "list_sources"
        ? [incoming, pictures, cards, albums]
        : cmd === "list_folders"
          ? folders
          : undefined,
  );
});

test("a long sorting source's name is cut before Sorting Box is, and nothing spills out of a row", async () => {
  const every = await listSources();
  const incoming = every.find((source) => source.kind === "sorting");
  if (!incoming) throw new Error("the mock has no sorting source");
  const long = "Photos from the old phone, before it was wiped and sold";
  const cards = { ...incoming, id: 9, title: "Cards", root: "E:\\Cards", rootFolderId: 99 };
  await createFolder(incoming.rootFolderId, "Day 2");
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Harness item={await inCairo("pyramid.jpg")} />);
      await screen.getByRole("button", { name: "Move to…" }).click();
      const picker = screen.getByRole("dialog", { name: "Move to" });
      const option = picker.getByRole("option", { name: /^Sorting Box/ });
      await expect.element(option).toBeVisible();
      const whole = (row: Element) => {
        const name = row.querySelector<HTMLElement>(".truncate");
        const detail = row.querySelector<HTMLElement>(".whitespace-nowrap");
        const edge = picker.element().getBoundingClientRect().right;
        return {
          name: name && name.scrollWidth <= name.clientWidth,
          cut: detail && detail.scrollWidth > detail.clientWidth,
          inside: [...row.children].every((child) => child.getBoundingClientRect().right <= edge),
        };
      };
      const tree = option.element();
      expect(whole(tree)).toEqual({ name: true, cut: true, inside: true });
      expect(withoutGlyphs(tree.textContent)).toBe(`Sorting Box${long}`);

      await picker.getByRole("combobox").fill("day");
      const found = picker.getByRole("option", { name: /^Day 2/ });
      await expect.element(found).toBeVisible();
      expect(whole(found.element())).toEqual({ name: true, cut: true, inside: true });
      expect(found.element().querySelector(".whitespace-nowrap")?.textContent).toBe(
        `Sorting Box · ${long}`,
      );
    },
    (cmd) =>
      cmd === "list_sources"
        ? [...every.map((one) => (one.id === incoming.id ? { ...one, title: long } : one)), cards]
        : undefined,
  );
});

test("each source heads the folders in it, which take no indent, and no row has a count", async () => {
  const screen = await render(<Harness item={await inCairo("pyramid.jpg")} />);
  await screen.getByRole("button", { name: "Move to…" }).click();
  const picker = screen.getByRole("dialog", { name: "Move to" });
  await expect.element(picker.getByRole("option", { name: /^People/ })).toBeVisible();
  const pictures = picker.getByRole("group", { name: "Pictures" });
  expect(rows(pictures.element())).toEqual(["Pictures", "People", "Trips", "Cairo · current"]);
  expect(rows(picker.getByRole("group", { name: "Sorting Box" }).element())).toEqual([
    "Sorting Box",
  ]);
  const inset = (name: RegExp) =>
    pictures
      .getByRole("option", { name })
      .element()
      .querySelector(".truncate")
      ?.getBoundingClientRect().left ?? 0;
  expect(inset(/People/)).toBe(inset(/Trips/));
  expect(inset(/Cairo/)).toBeGreaterThan(inset(/Trips/));
  expect(withoutGlyphs(picker.element().textContent)).not.toMatch(/\d/);

  await picker.getByRole("option", { name: /^People/ }).click();
  await screen.getByRole("button", { name: "Move to…" }).click();
  const recent = screen.getByRole("group", { name: "Recent" }).getByRole("option").first();
  await expect.element(recent).toBeVisible();
  expect(withoutGlyphs(recent.element().textContent)).toBe("PeoplePictures");
});

test("the current row says current at its end, and its name is not cut", async () => {
  const screen = await render(<Harness item={await inCairo("pyramid.jpg")} />);
  await screen.getByRole("button", { name: "Move to…" }).click();
  const picker = screen.getByRole("dialog", { name: "Move to" });
  const cairo = picker.getByRole("option", { name: "Cairo current", exact: true });
  await expect.element(cairo).toBeVisible();

  const name = cairo.getByText("Cairo", { exact: true }).element();
  expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
  expect(cairo.element().getBoundingClientRect().right).toBeLessThanOrEqual(
    picker.element().getBoundingClientRect().right,
  );
});

test("picking a folder moves the file there and says so at the foot, and it joins Recent", async () => {
  const item = await inCairo("pyramid.jpg");
  const screen = await render(<Harness item={item} />);
  await screen.getByRole("button", { name: "Move to…" }).click();
  await screen.getByRole("option", { name: /^People/ }).click();

  await expect.element(screen.getByText("Moved pyramid.jpg to People.")).toBeVisible();
  expect((await folderItems(5)).map((row) => row.diskName)).toEqual(["pyramid.jpg"]);

  await screen.getByRole("button", { name: "Move to…" }).click();
  await expect.element(screen.getByText("Recent")).toBeVisible();
});

test("typing filters the tree to the folders it names, and Enter picks the first", async () => {
  const screen = await render(<Harness item={await inCairo("sphinx.jpg")} />);
  await screen.getByRole("button", { name: "Move to…" }).click();
  await userEvent.keyboard("peo");
  await expect.poll(() => rows(document.body)).toEqual(["People · Pictures"]);

  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("Moved sphinx.jpg to People.")).toBeVisible();
});

test("a name already taken where it is going stays, and the banner says why", async () => {
  const felucca = await inCairo("felucca.mp4");
  await renameItem(felucca.id, "cover.jpg");
  const item = (await itemDetail(felucca.id)) as ItemDetail;
  const screen = await render(<Harness item={item} />);
  await screen.getByRole("button", { name: "Move to…" }).click();
  await screen.getByRole("option", { name: /^Pictures/ }).click();

  await expect.element(screen.getByText("cover.jpg could not go to Pictures")).toBeVisible();
  await expect.element(screen.getByText("Not Moved")).toBeVisible();
  await expect.element(screen.getByText("Name taken in Pictures")).toBeVisible();
});

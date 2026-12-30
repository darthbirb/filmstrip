import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { failCommand } from "../../dev/mock";
import { settled, watchPlaces } from "../../dev/places";
import { type Held, holding, recording } from "../../dev/recording";
import type { Coverage } from "../../ipc/bindings/Coverage";
import type { Covered } from "../../ipc/bindings/Covered";
import { folderItems, undoLast } from "../../ipc/commands";
import { restingBox } from "../../ui/Still";
import { Grid } from "../grid/Grid";
import { SelectionBar } from "../grid/SelectionBar";
import { checkAll, clearChecked } from "../grid/selection";
import { libraryChanged } from "../library";
import { getNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { undo } from "../undo/undo";
import { TagSheet } from "./TagSheet";

// Against the dev mock: Cairo (6) holds felucca.mp4, pyramid.jpg and sphinx.jpg, none tagged of
// their own. Pictures gives its name, Trips its name, travel and trip:egypt 2024, and Cairo its
// name, egypt and location:cairo.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

beforeEach(async () => {
  while (await undoLast()) {}
  setNews(null);
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  clearChecked();
});

async function renderGrid(width = 900) {
  await page.viewport(1200, 800);
  render(
    <div
      data-testid="frame"
      style={{ display: "flex", flexDirection: "column", width, height: 700 }}
    >
      <div style={{ flex: 1, minHeight: 0 }}>
        <Grid mode="uniform" />
      </div>
      <SelectionBar />
    </div>,
  );
  await expect.element(page.getByRole("button", { name: "sphinx.jpg" })).toBeVisible();
}

const box = (name: string) => page.getByRole("checkbox", { name: `Select ${name}` });
const bar = () => page.getByRole("toolbar", { name: "Selection" });
const tagButton = () => bar().getByRole("button", { name: "Tag…" }).last();
const sheet = (count: number) => page.getByRole("dialog", { name: `Tag ${count} Files` });
const field = (count: number) => page.getByRole("combobox", { name: `Add Tag to ${count} Files` });
const headings = () =>
  [...document.querySelectorAll("[role=dialog] section")].map((one) =>
    one.getAttribute("aria-label"),
  );
const own = () =>
  [...document.querySelectorAll("[role=dialog] section[data-own] [data-stop]")].map((chip) =>
    chip.getAttribute("aria-label"),
  );
const line = () => {
  const news = getNews();
  return news?.kind === "done" || news?.kind === "undone" ? news.line : null;
};
const cairo = async () => (await folderItems(6)).map((row) => row.id);

async function openOnAll() {
  await renderGrid();
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  await expect.element(bar().getByText("3 selected", { exact: true }).last()).toBeVisible();
  await userEvent.click(tagButton());
  await expect.element(sheet(3)).toBeVisible();
}

test("Tag… opens over the grid with the field focused, and what the set inherits under each folder", async () => {
  await openOnAll();

  await expect.element(field(3)).toHaveFocus();
  await expect.element(tagButton()).toHaveAttribute("aria-expanded", "true");
  await expect.poll(headings).toEqual(["From Pictures", "From Trips", "From Cairo"]);
  // What a folder gives comes off at the folder, so it has neither + nor ×.
  expect(sheet(3).getByRole("button").elements()).toEqual([]);
  const drawn = sheet(3).element().getBoundingClientRect();
  const button = restingBox(tagButton().element() as HTMLElement);
  expect(drawn.bottom).toBeLessThan(button.top);
  expect(drawn.left).toBeCloseTo(button.left, 0);

  await userEvent.click(tagButton());
  await expect.element(sheet(3)).not.toBeInTheDocument();
  await expect.element(tagButton()).toHaveAttribute("aria-expanded", "false");
});

test("Enter adds the tag to every file as one batch, with the Line, and Undo takes it off again", async () => {
  await openOnAll();
  await recording(async (calls) => {
    await userEvent.type(field(3), "Golden  Hour{Enter}");
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "add_items_tag")?.[1])
      .toEqual({ itemIds: await cairo(), value: "golden hour" });
  });

  await expect.poll(own).toEqual(["golden hour"]);
  expect(headings()[0]).toBe("Their Own");
  await expect.poll(line).toBe("Added golden hour to 3 files.");
  await expect.element(field(3)).toHaveFocus();
  await expect.element(field(3)).toHaveValue("");

  await undo();
  await expect.poll(own).toEqual([]);
  expect(line()).toBe("Removed golden hour from 3 files.");
});

test("a chip on some of the set adds to the rest, and × takes it off every file that has it", async () => {
  await renderGrid();
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(tagButton());
  await userEvent.type(page.getByRole("combobox", { name: "Add Tag to 1 File" }), "dawn{Enter}");
  await expect.poll(own).toEqual(["dawn"]);
  await userEvent.keyboard("{Escape}");
  checkAll();
  await expect.element(bar().getByText("3 selected", { exact: true }).last()).toBeVisible();
  await userEvent.click(tagButton());

  const chip = sheet(3).getByRole("button", { name: "dawn, 1 of 3" });
  await expect.element(chip).toBeVisible();
  expect(chip.element().tagName).toBe("BUTTON");
  expect(chip.element().querySelector("button, [role=button]")).toBeNull();
  await userEvent.hover(chip);
  await userEvent.click(sheet(3).getByRole("button", { name: "Add to the Other 2" }));
  await expect.poll(own).toEqual(["dawn"]);
  await expect.poll(line).toBe("Added dawn to 2 files.");

  const all = sheet(3).getByRole("button", { name: "dawn", exact: true });
  await userEvent.hover(all);
  await recording(async (calls) => {
    await userEvent.click(sheet(3).getByRole("button", { name: "Remove from 3 Files" }));
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "remove_items_tag")?.[1])
      .toMatchObject({ itemIds: await cairo() });
  });
  await expect.poll(own).toEqual([]);
  expect(headings()[0]).toBe("From Pictures");
  await expect.poll(line).toBe("Removed dawn from 3 files.");

  await undo();
  await expect.poll(own).toEqual(["dawn"]);
});

test("an add or a take-off that fails says why at the foot, and the typed value comes back", async () => {
  await openOnAll();
  await userEvent.type(field(3), "felucca{Enter}");
  await expect.poll(own).toEqual(["felucca"]);

  failCommand("add_items_tag", { kind: "permissionDenied" });
  failCommand("remove_items_tag", { kind: "busy" });
  try {
    await userEvent.type(field(3), "dawn{Enter}");
    await expect
      .poll(getNews)
      .toEqual({ kind: "failed", line: "Could not add dawn to 3 files. Windows refused access." });
    await expect.element(field(3)).toHaveValue("dawn");
    await expect.element(field(3)).toHaveFocus();
    expect(own()).toEqual(["felucca"]);

    const chip = sheet(3).getByRole("button", { name: "felucca", exact: true });
    await userEvent.hover(chip);
    await userEvent.click(sheet(3).getByRole("button", { name: "Remove from 3 Files" }));
    await expect.poll(getNews).toEqual({
      kind: "failed",
      line: "Could not remove felucca from 3 files. The index is busy. Try again in a moment.",
    });
    expect(own()).toEqual(["felucca"]);
  } finally {
    failCommand("add_items_tag", null);
    failCommand("remove_items_tag", null);
  }
});

test("a tag every checked file carries is refused where it is typed, and says whose it is", async () => {
  await openOnAll();
  await recording(async (calls) => {
    await userEvent.type(field(3), "egypt{Enter}");
    await expect.element(sheet(3).getByText("All 3 already have egypt, from Cairo.")).toBeVisible();
    await expect.element(field(3)).toHaveAttribute("aria-invalid", "true");
    expect(calls.some(([cmd]) => cmd === "add_items_tag")).toBe(false);
  });
});

test("from the keyboard Tab reaches the set's own, Delete takes one off, and Escape goes back to Tag…", async () => {
  await openOnAll();
  await userEvent.type(field(3), "dawn{Enter}");
  await expect.poll(own).toEqual(["dawn"]);

  await userEvent.keyboard("{Tab}");
  await expect.element(sheet(3).getByRole("button", { name: "dawn", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Delete}");
  await expect.poll(own).toEqual([]);
  await expect.poll(line).toBe("Removed dawn from 3 files.");

  await userEvent.keyboard("{Escape}");
  await expect.element(sheet(3)).not.toBeInTheDocument();
  await expect.element(tagButton()).toHaveFocus();
});

test("Tag… on the set's right-click menu opens the same sheet against the bar", async () => {
  await renderGrid();
  await userEvent.click(box("pyramid.jpg"));
  await userEvent.click(box("sphinx.jpg"));
  await userEvent.click(page.getByRole("button", { name: "sphinx.jpg", exact: true }), {
    button: "right",
  });
  await userEvent.click(page.getByRole("menuitem", { name: "Tag…" }));
  await expect.element(sheet(2)).toBeVisible();
  await expect.element(field(2)).toHaveFocus();
});

const more = () => bar().getByRole("button", { name: "More" }).last();
const outline = (count: number) => getComputedStyle(field(count).element()).outlineStyle;
const metAbove = (count: number, button: Element) => {
  const drawn = sheet(count).element().getBoundingClientRect();
  const at = restingBox(button as HTMLElement);
  expect(drawn.bottom).toBeLessThan(at.top);
  expect(drawn.left).toBeCloseTo(at.left, 0);
};

test("at the grid's narrowest Tag… on More opens the sheet against More, and Escape goes back to it", async () => {
  await renderGrid(320);
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  await userEvent.click(more());
  await userEvent.click(page.getByRole("menuitem", { name: "Tag…" }));

  await expect.element(sheet(3)).toBeVisible();
  await expect.element(field(3)).toHaveFocus();
  metAbove(3, more().element());
  await userEvent.keyboard("{Escape}");
  await expect.element(sheet(3)).not.toBeInTheDocument();
  await expect.element(more()).toHaveFocus();
});

test("the sheet keeps its place while Tag… lifts, goes down and settles", async () => {
  await renderGrid();
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  await expect.element(tagButton()).toBeVisible();
  await userEvent.hover(box("felucca.mp4"));
  await settled();
  const rest = tagButton().element().getBoundingClientRect();

  const places = watchPlaces();
  await userEvent.click(tagButton(), { delay: 100 });
  await userEvent.hover(field(3));
  await settled();
  expect(tagButton().element().getBoundingClientRect().left).toBe(rest.left - 1);
  const { offsetLeft, offsetTop } = sheet(3).element() as HTMLElement;
  expect(sheet(3).element().getBoundingClientRect().left).toBe(rest.left);
  await userEvent.hover(tagButton());
  await settled();
  await userEvent.click(tagButton(), { delay: 100 });
  await expect.element(sheet(3)).not.toBeInTheDocument();
  expect(places()).toEqual([`${offsetLeft}, ${offsetTop}`]);
});

test("Tag… pressed while the sheet fades out opens it again", async () => {
  await openOnAll();
  const first = sheet(3).element();
  document.documentElement.style.setProperty("--motion-quick", "60s");
  try {
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => first.matches(":popover-open")).toBe(false);
    expect(first.isConnected).toBe(true);
    await expect.element(tagButton()).toHaveAttribute("aria-expanded", "false");
    await userEvent.keyboard("{Enter}");
    await expect.element(field(3)).toHaveFocus();
    expect(first.isConnected).toBe(false);
  } finally {
    document.documentElement.style.removeProperty("--motion-quick");
  }
});

test("once the sheet against More has closed, More's own menu still opens against More", async () => {
  await renderGrid(320);
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  const at = async () => {
    await settled();
    await userEvent.click(more());
    const menu = page.getByRole("menu", { name: "More" });
    await expect.element(menu).toBeVisible();
    await settled();
    const drawn = menu.element().getBoundingClientRect();
    const box = (more().element().parentElement as HTMLElement).getBoundingClientRect();
    return [drawn.left - box.left, drawn.bottom - box.top];
  };
  const first = await at();
  await userEvent.click(page.getByRole("menuitem", { name: "Tag…" }));
  await expect.element(sheet(3)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(sheet(3)).not.toBeInTheDocument();
  expect(await at()).toEqual(first);
  await userEvent.keyboard("{Escape}");
});

test("a chip's × can be clicked as soon as it shows, while the bar's buttons still move", async () => {
  await renderGrid();
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  await expect.element(tagButton()).toBeVisible();
  // The bar alone is slow: a sheet still growing is not yet where it can be clicked.
  (bar().element() as HTMLElement).style.setProperty("--motion-quick", "10s");
  await userEvent.click(tagButton());
  await userEvent.type(field(3), "dawn{Enter}");
  await expect.poll(own).toEqual(["dawn"]);
  await userEvent.hover(sheet(3).getByRole("button", { name: "dawn", exact: true }));
  expect(tagButton().element().getAnimations().length).toBeGreaterThan(0);
  await userEvent.click(sheet(3).getByRole("button", { name: "Remove from 3 Files" }), {
    timeout: 2000,
  });
  await expect.poll(own).toEqual([]);
});

test("while it is open the sheet follows Tag… into More, and stays half the grid's height", async () => {
  await openOnAll();
  const frame = page.getByTestId("frame").element() as HTMLElement;

  frame.style.width = "320px";
  await expect.element(more()).toBeVisible();
  await expect.element(tagButton()).not.toBeInTheDocument();
  await expect
    .poll(() => sheet(3).element().getBoundingClientRect().left)
    .toBeCloseTo(restingBox(more().element() as HTMLElement).left, 0);
  metAbove(3, more().element());

  frame.style.height = "400px";
  const grid = () => frame.firstElementChild?.clientHeight ?? 0;
  await expect
    .poll(() => Number.parseFloat(getComputedStyle(sheet(3).element()).maxHeight))
    .toBeCloseTo(grid() / 2, 0);
  expect(grid()).toBeLessThan(400);

  frame.style.width = "900px";
  await expect.element(tagButton()).toBeVisible();
  await expect
    .poll(() => sheet(3).element().getBoundingClientRect().left)
    .toBeCloseTo(restingBox(tagButton().element() as HTMLElement).left, 0);
  await userEvent.keyboard("{Escape}");
  await expect.element(tagButton()).toHaveFocus();
});

test("a click opens the field with no ring, and the keyboard's arrival draws it", async () => {
  await openOnAll();
  await expect.element(field(3)).toHaveFocus();
  expect(outline(3)).toBe("none");

  await userEvent.type(field(3), "dawn{Enter}");
  await expect.poll(own).toEqual(["dawn"]);
  expect(outline(3)).toBe("none");
  await userEvent.keyboard("{Tab}");
  await expect.element(sheet(3).getByRole("button", { name: "dawn", exact: true })).toHaveFocus();
  await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
  await expect.element(field(3)).toHaveFocus();
  expect(outline(3)).toBe("solid");

  await userEvent.click(field(3));
  expect(outline(3)).toBe("none");
});

test("Tag… opened with Enter opens the field ringed", async () => {
  await renderGrid();
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  await expect.element(bar().getByText("3 selected", { exact: true }).last()).toBeVisible();
  tagButton().element().focus();
  await userEvent.keyboard("{Enter}");

  await expect.element(field(3)).toHaveFocus();
  expect(outline(3)).toBe("solid");
});

test("while what the set carries is read, stand-ins hold Their Own and the source's own folder", async () => {
  await renderGrid();
  await userEvent.click(box("felucca.mp4"));
  checkAll();
  await expect.element(bar().getByText("3 selected", { exact: true }).last()).toBeVisible();
  await recording(
    async () => {
      await userEvent.click(tagButton());
      await expect.element(sheet(3)).toBeVisible();
      const words = [...sheet(3).element().querySelectorAll("p")].map((one) => one.textContent);
      expect(words).toEqual(["3 Files", "Their Own", "From Pictures"]);
      const held = sheet(3).element().querySelectorAll("[aria-hidden] > span");
      expect(held.length).toBe(4);
      for (const one of held) expect(getComputedStyle(one).boxShadow).toBe("none");
    },
    (cmd) => (cmd === "selection_tag_coverage" ? new Promise(() => {}) : undefined),
  );
});

const carrying = (value: string): Coverage => ({
  files: 3,
  own: [{ tagId: 900, key: null, value, name: false, files: 3 }],
  folders: [],
});

/** The sheet on its own, over a set the test chooses and can change. */
async function sheetOver(itemIds: readonly number[]) {
  const anchor = document.createElement("button");
  document.body.append(anchor);
  const over = (ids: readonly number[]) => (
    <TagSheet itemIds={ids} anchor={anchor} onClose={() => undefined} onGone={() => undefined} />
  );
  const screen = await render(over(itemIds));
  return {
    change: (ids: readonly number[]) => screen.rerender(over(ids)),
    done: async () => {
      await screen.unmount();
      anchor.remove();
    },
  };
}

test("an older read of what the set carries that ends last leaves the newer one's", async () => {
  const ids = await cairo();
  await holding("selection_tag_coverage", async (held) => {
    const sheet = await sheetOver(ids);
    await libraryChanged();
    await libraryChanged();
    await expect.poll(() => held.length).toBe(3);
    const [older, failing, newer] = held as [Held, Held, Held];
    await newer.answer(carrying("newer"));
    await expect.poll(own).toEqual(["newer"]);
    await older.answer(carrying("older"));
    await failing.fail();
    expect(own()).toEqual(["newer"]);
    await sheet.done();
  });
});

test("a newer read of what the set carries that fails leaves the older one's to show", async () => {
  const ids = await cairo();
  await holding("selection_tag_coverage", async (held) => {
    const sheet = await sheetOver(ids);
    await libraryChanged();
    await expect.poll(() => held.length).toBe(2);
    await held[1]?.fail();
    await held[0]?.answer(carrying("older"));
    await expect.poll(own).toEqual(["older"]);
    await sheet.done();
  });
});

test("a tag added as a file leaves the set reads what the files still in it carry", async () => {
  const ids = await cairo();
  const still = ids.slice(1);
  const sheet = await sheetOver(ids);
  await expect.element(field(3)).toHaveFocus();
  await holding("add_items_tag", async (adding) => {
    await userEvent.type(field(3), "dawn{Enter}");
    await expect.poll(() => adding.length).toBe(1);
    await sheet.change(still);
    await recording(async (calls) => {
      await adding[0]?.answer(null);
      const asked = () => calls.filter(([cmd]) => cmd === "selection_tag_coverage");
      await expect.poll(() => asked().length).toBe(1);
      expect(asked()[0]?.[1]).toEqual({ itemIds: still });
    });
  });
  await sheet.done();
});

const standIns = () => document.querySelectorAll("[role=dialog] [aria-hidden] > span").length;

test("a late read of the files before never shows once the checked files have changed", async () => {
  const ids = await cairo();
  await holding("selection_tag_coverage", async (held) => {
    const sheet = await sheetOver(ids);
    await libraryChanged();
    await expect.poll(() => held.length).toBe(2);
    await sheet.change(ids.slice(1));
    await expect.poll(() => held.length).toBe(3);
    const [answered, failed, current] = held as [Held, Held, Held];
    await answered.answer(carrying("before"));
    expect(own()).toEqual([]);
    await current.answer(carrying("current"));
    await expect.poll(own).toEqual(["current"]);
    await failed.fail();
    expect(own()).toEqual(["current"]);
    await sheet.done();
  });
});

test("the tags of the files before stand until the new files' are read, and go if that fails", async () => {
  const ids = await cairo();
  await holding("selection_tag_coverage", async (held) => {
    const sheet = await sheetOver(ids);
    await expect.poll(() => held.length).toBe(1);
    await held[0]?.answer(carrying("before"));
    await expect.poll(own).toEqual(["before"]);
    expect(standIns()).toBe(0);

    await sheet.change(ids.slice(1));
    await expect.poll(() => held.length).toBe(2);
    expect(own()).toEqual(["before"]);
    await held[1]?.fail();
    await expect.poll(own).toEqual([]);
    expect(standIns()).toBeGreaterThan(0);

    await libraryChanged();
    await held[2]?.answer(carrying("current"));
    await expect.poll(own).toEqual(["current"]);
    await libraryChanged();
    await held[3]?.fail();
    expect(own(), "the same files keep what was read").toEqual(["current"]);
    await sheet.done();
  });
});

test("an add and a removal begun as the checked files change go to the files checked now", async () => {
  const ids = await cairo();
  const still = ids.slice(1);
  await holding("selection_tag_coverage", async (held) => {
    const sheet = await sheetOver(ids);
    await expect.poll(() => held.length).toBe(1);
    await held[0]?.answer(carrying("before"));
    await expect.poll(own).toEqual(["before"]);
    await sheet.change(still);
    await holding("remove_items_tag", async (removing) => {
      await holding("add_items_tag", async (adding) => {
        expect(own(), "the new files are not read yet").toEqual(["before"]);
        document.querySelector<HTMLElement>("[data-own] [data-stop]")?.focus();
        await userEvent.keyboard("{Delete}");
        await expect
          .poll(() => removing.map((one) => one.args))
          .toEqual([{ itemIds: still, tagId: 900 }]);
        await userEvent.type(field(2), "dusk{Enter}");
        await expect
          .poll(() => adding.map((one) => one.args))
          .toEqual([{ itemIds: still, value: "dusk" }]);
        await removing[0]?.answer(null);
        await adding[0]?.answer(null);
      });
    });
    await sheet.done();
  });
});

test("a tag taken off as the checked files change hands its stop on once they are read", async () => {
  const ids = await cairo();
  const both: Coverage = {
    ...carrying("dawn"),
    own: [...carrying("dawn").own, { ...(carrying("dusk").own[0] as Covered), tagId: 901 }],
  };
  await holding("selection_tag_coverage", async (held) => {
    const sheet = await sheetOver(ids);
    await expect.poll(() => held.length).toBe(1);
    await held[0]?.answer(both);
    await expect.poll(own).toEqual(["dawn", "dusk"]);
    const stop = (at: number) =>
      document.querySelectorAll<HTMLElement>("[data-own] [data-stop]").item(at);
    stop(0).focus();
    await recording(
      async () => {
        await userEvent.keyboard("{Delete}");
        await expect.poll(() => held.length).toBe(2);
      },
      (cmd) => (cmd === "remove_items_tag" ? null : undefined),
    );
    await sheet.change(ids.slice(1));
    await expect.poll(() => held.length).toBe(3);
    await held[1]?.answer(both);
    await expect.poll(() => held.length).toBe(4);
    await held[3]?.answer(carrying("dusk"));
    await expect.poll(own).toEqual(["dusk"]);
    await expect.poll(() => document.activeElement).toBe(stop(0));
    await sheet.done();
  });
});

test("an add that ends once the sheet has closed reads nothing more", async () => {
  const sheet = await sheetOver(await cairo());
  await expect.element(field(3)).toHaveFocus();
  await holding("add_items_tag", async (adding) => {
    await userEvent.type(field(3), "dusk{Enter}");
    await expect.poll(() => adding.length).toBe(1);
    await sheet.done();
    await holding("selection_tag_coverage", async (held) => {
      await adding[0]?.answer(null);
      expect(held).toHaveLength(0);
    });
  });
});

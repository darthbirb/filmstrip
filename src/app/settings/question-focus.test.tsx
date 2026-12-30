import { useState } from "react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { LEAST } from "../../dev/least";
import { settled } from "../../dev/places";
import { recording } from "../../dev/recording";
import {
  ANSWERS,
  button,
  calm,
  dialog,
  putBack,
  SOURCES,
  STATES,
  type State,
  section,
  standing,
} from "../../dev/settings-states";
import type { SourceSummary } from "../../ipc/bindings/SourceSummary";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { Settings } from "./Settings";

// Where the keyboard and a screen reader are before, during and after a question in Settings.
// DESIGN.md "Components".

const root = document.documentElement;
const box = (element: Element) => element.getBoundingClientRect();
const state = (what: string) => STATES.find((one) => one.what === what) as State;

beforeEach(async () => {
  calm();
  await page.viewport(1280, 800);
});
afterEach(putBack);

function Asking({ id }: { id: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ask
      </button>
      <Settings open={open} onClose={() => setOpen(false)} section="sources" asking={id} />
    </>
  );
}

/** Settings, opened as a source's menu in navigation opens it: already asking to remove one. */
async function openedAsking(id: number, work: () => Promise<void>) {
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Asking id={id} />);
      await button("Ask").click();
      await work();
      await screen.unmount();
    },
    (cmd) => ANSWERS[cmd],
  );
}

test("opened asking to remove a source, Settings puts the keyboard on Cancel and nowhere before it", async () => {
  const went: string[] = [];
  const note = (event: FocusEvent) => {
    const to = event.target as HTMLElement;
    if (to.closest("dialog")) went.push(to.getAttribute("aria-label") ?? to.textContent ?? "");
  };
  document.addEventListener("focusin", note);
  try {
    await openedAsking(1, async () => {
      await expect.element(button("Cancel")).toHaveFocus();
      await settled();
      expect(went).toEqual(["Cancel"]);
      await userEvent.keyboard("{Escape}");
      await expect.element(button("Remove Pictures")).toHaveFocus();
      await expect.element(page.getByRole("dialog")).toBeVisible();
    });
  } finally {
    document.removeEventListener("focusin", note);
  }
});

test("opened asking about a source far down, Settings shows its row with the question", async () => {
  await openedAsking(12, async () => {
    await expect.element(button("Cancel")).toHaveFocus();
    await settled();
    const room = box(button("Cancel").element().closest(".overflow-auto") as Element);
    const name = page.getByRole("dialog").getByText("Folder 7", { exact: true });
    await expect.poll(() => box(button("Cancel").element()).bottom).toBeLessThan(room.bottom);
    expect(box(name.element()).top).toBeGreaterThan(room.top);
    await button("Cancel").click();
    await expect.element(button("Remove Folder 7")).toHaveFocus();
  });
});

for (const [how, leave, back] of [
  ["another section", () => button("Trash").click(), () => button("Sources").click()],
  [
    "what is typed to find a setting",
    () => page.getByRole("searchbox").fill("trash"),
    () => page.getByRole("searchbox").fill(""),
  ],
] as const) {
  test(`opened asking to remove a source, Sources left by ${how} does not ask again`, async () => {
    await openedAsking(1, async () => {
      await expect.element(button("Cancel")).toHaveFocus();
      await leave();
      await expect.element(page.getByRole("region", { name: "Trash" })).toBeVisible();
      await back();
      await expect.element(page.getByRole("region", { name: "Sources" })).toBeVisible();
      await expect.element(button("Remove Pictures")).toBeEnabled();
      expect(button("Cancel").elements()).toHaveLength(0);
    });
  });
}

for (const [what, words] of [
  ["Sources asking to remove one", /^Remove Pictures\? The folder and its files stay on disk\./],
  ["Tags asking to delete one", /^Delete dawn\?/],
  ["Tags asking to merge one", /^winter is already a tag/],
  ["Backups asking to restore one", /^Restore the index from/],
  ["Trash asking to empty it", /^Permanently delete the 1,234,567 files/],
] as const) {
  test(`${what}: a screen reader hears the question on Cancel, once`, async () => {
    await standing(state(what), () => {
      const cancel = button("Cancel").element();
      const heard: string[] = [];
      for (let up = cancel.parentElement; up && up !== section(); up = up.parentElement) {
        if (!up.matches("fieldset, [role=group], [aria-labelledby], [aria-label]")) continue;
        const by = up.getAttribute("aria-labelledby");
        const named = by ? document.getElementById(by)?.textContent : up.textContent;
        heard.push(up.getAttribute("aria-label") ?? named ?? "");
      }
      expect(heard.filter((one) => words.test(one))).toHaveLength(1);
      expect(heard.filter((one) => /^(Tags|Labels|Backups) (in|of) the/.test(one))).toHaveLength(
        heard.length - 1,
      );
      expect(cancel.getAttribute("aria-describedby")).toBeNull();
      expect(page.getByRole("group", { name: words }).elements()).toHaveLength(1);
    });
  });
}

for (const [width, height, size] of [
  [1280, 800, 16],
  [1280, 800, 32],
  [960, 600, 16],
  [960, 600, 32],
  [640, 480, 16],
  ...LEAST,
] as const) {
  test(`at ${width} by ${height} and ${size / 0.16}% a source that asks keeps every part of its row in place`, async () => {
    await page.viewport(width, height);
    root.style.fontSize = `${size}px`;
    await standing(state("Sources"), async () => {
      const remove = button("Remove Pictures").element() as HTMLElement;
      const row = remove.closest(".bg-panel") as HTMLElement;
      const scroller = row.closest(".overflow-auto") as HTMLElement;
      const parts = () => ({
        name: page.getByRole("dialog").getByText("Pictures", { exact: true }).element(),
        folder: page
          .getByRole("dialog")
          .getByText("D:\\Media\\Pictures", { exact: true })
          .element(),
        count: row.querySelector(".tabular-nums") as Element,
        kind: button(/^Kind of Pictures:/).element(),
        reveal: button("Show Pictures in Explorer").element(),
        remove: button("Remove Pictures").element(),
      });
      // Where each stands in the list, whatever is scrolled to.
      const places = () =>
        Object.entries(parts()).map(([part, one]) => {
          const { left, top, height: tall } = box(one);
          const down = Math.round(top - box(scroller).top + scroller.scrollTop);
          return [part, Math.round(left), down, Math.round(tall)];
        });
      const before = places();
      remove.click();
      await expect.element(button("Cancel")).toHaveFocus();
      await settled();
      await expect.poll(() => document.getAnimations().length).toBe(0);
      expect(places()).toEqual(before);
      // It scrolls only where the question would not all be in sight otherwise.
      const asked = box(row.querySelector("[data-asked]") as Element);
      const ends = asked.bottom - box(scroller).top + scroller.scrollTop;
      if (ends <= scroller.clientHeight) expect(scroller.scrollTop).toBe(0);
      await userEvent.keyboard("{Escape}");
      await expect.element(button("Remove Pictures")).toHaveFocus();
      expect(places()).toEqual(before);
    });
  });
}

test("a source's row stays as it is when its kind changes", async () => {
  await standing(state("Sources"), async () => {
    const left = () => box(button(/^Kind of Pictures:/).element());
    const library = left();
    SOURCES[0] = { ...SOURCES[0], kind: "sorting" } as SourceSummary;
    try {
      await loadIndex();
      await expect.element(button("Kind of Pictures: Sorting")).toBeVisible();
      expect(left().left).toBe(library.left);
      expect(left().width).toBe(library.width);
    } finally {
      SOURCES[0] = { ...SOURCES[0], kind: "library" } as SourceSummary;
    }
  });
});

test("a removal hands the keyboard to the next source, the one before, then Add Source…", async () => {
  let left = SOURCES.slice(0, 3);
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Settings open onClose={() => undefined} section="sources" />);
      const remove = async (title: string) => {
        await button(`Remove ${title}`).click();
        await button("Remove Source").click();
      };
      const [pictures, long, archive] = left.map((one) => one.title) as [string, string, string];
      await remove(long);
      await expect.element(button(`Remove ${archive}`)).toHaveFocus();
      await remove(archive);
      await expect.element(button(`Remove ${pictures}`)).toHaveFocus();
      await remove(pictures);
      await expect.element(button("Add Source…")).toHaveFocus();
      await screen.unmount();
    },
    (cmd, args) => {
      if (cmd === "list_sources") return left;
      if (cmd === "remove_source") {
        const { id } = args as { id: number };
        left = left.filter((one) => one.id !== id);
        return null;
      }
      return ANSWERS[cmd];
    },
  );
});

test("a removal that fails puts the keyboard back on that source's Remove", async () => {
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      const screen = await render(<Settings open onClose={() => undefined} section="sources" />);
      await button("Remove Pictures").click();
      await button("Remove Source").click();
      await expect.element(page.getByText(/^Pictures was not removed\./)).toBeVisible();
      await expect.element(button("Remove Pictures")).toHaveFocus();
      await screen.unmount();
    },
    (cmd) => {
      if (cmd === "remove_source") throw { kind: "db", reason: { kind: "busy" } };
      return ANSWERS[cmd];
    },
  );
});

test("a section opens at its top, wherever the last one was scrolled to", async () => {
  await standing(state("Sources"), async () => {
    const scroller = () => section().querySelector(".overflow-auto") as HTMLElement;
    scroller().scrollTop = 500;
    expect(scroller().scrollTop).toBeGreaterThan(200);
    await button("Destination Keys").click();
    await expect.element(button("Choose Folder…").first()).toBeInTheDocument();
    expect(scroller().scrollHeight).toBeGreaterThan(scroller().clientHeight);
    expect(scroller().scrollTop).toBe(0);
  });
});

test("every box and field in a section begins and ends on the same lines", async () => {
  for (const [width, height, size] of [[1280, 800, 16], [960, 600, 32], ...LEAST] as const) {
    for (const what of ["Tags", "Backups", "Sources", "Destination Keys"]) {
      calm();
      await page.viewport(width, height);
      root.style.fontSize = `${size}px`;
      await standing(state(what), () => {
        const edges = [...section().querySelectorAll('.rounded-overlay, input[type="search"]')].map(
          (one) => `${Math.round(box(one).left)} to ${Math.round(box(one).right)}`,
        );
        expect(edges.length, what).toBeGreaterThan(0);
        expect([...new Set(edges)], `${what} at ${width}, ${size}px`).toHaveLength(1);
      });
    }
  }
  expect(dialog()).toBeNull();
});

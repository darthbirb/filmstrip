import { emit } from "@tauri-apps/api/event";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { heldBy } from "../../dev/menu-facts";
import { recording } from "../../dev/recording";
import type { Progress } from "../../ipc/bindings/Progress";
import { listSources, undoLast } from "../../ipc/commands";
import { Grid } from "../grid/Grid";
import { RELOAD_WINDOW_MS } from "../library";
import { Foot } from "../navigation/Foot";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { Navigation } from "../navigation/Navigation";
import { openFolders, setOpenFolders } from "../navigation/open-folders";
import { watchWork } from "../navigation/work-store";
import { type Place, setPlace } from "../place";
import { showReport } from "../undo/report-store";
import { resetRecount, watchCopies } from "./copy";
import { ExplorerGhost, PickHost, useExplorerDrops } from "./drop";

// Against the dev mock: Pictures (D:\Pictures) holds People (5, empty) and Trips (4), Trips holds
// Cairo (6), and Archive is away.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

const DOWNLOADS = [
  "C:\\Users\\Ana\\Downloads\\IMG_5001.jpg",
  "C:\\Users\\Ana\\Downloads\\IMG_5002.jpg",
];

beforeAll(async () => {
  await watchWork();
  await watchCopies();
});

beforeEach(async () => {
  resetRecount();
  while (await undoLast()) {}
  setNews(null);
  showReport(null);
  resetIndex();
  await loadIndex();
  setOpenFolders(new Set());
  openFolders([1, 4]);
  setPlace(CAIRO);
});

/** Waits out `count` frames, and says when the last of them began. */
function frames(count: number) {
  return new Promise<number>((done) => {
    let left = count;
    const next = (now: number) => {
      left -= 1;
      if (left > 0) requestAnimationFrame(next);
      else done(now);
    };
    requestAnimationFrame(next);
  });
}

function Drops() {
  useExplorerDrops();
  return <ExplorerGhost />;
}

async function renderAll() {
  await page.viewport(1200, 800);
  render(
    <>
      <div style={{ display: "flex", height: 600 }}>
        <nav style={{ width: 260, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, overflow: "auto" }}>
            <Navigation />
          </div>
          <Foot />
        </nav>
        <div style={{ width: 800 }}>
          <Grid mode="uniform" />
        </div>
      </div>
      <Drops />
    </>,
  );
  await expect.element(row("People")).toBeVisible();
}

const row = (name: string | RegExp) => page.getByRole("treeitem", { name, exact: true });

/** Where Explorer says the pointer is: over an element, in the webview's physical pixels. */
function over(element: Element) {
  const box = element.getBoundingClientRect();
  const scale = window.devicePixelRatio;
  return { x: (box.left + 40) * scale, y: (box.top + box.height / 2) * scale };
}

/** Explorer carries `paths` in over `element` and rests there. */
async function carryOver(paths: string[], element: Element) {
  await emit("tauri://drag-enter", { paths, position: over(element) });
  await emit("tauri://drag-over", { position: over(element) });
}

const ghost = (text: string) => page.getByText(text, { exact: true });

test("files from Explorer over a folder's row say where they go, and letting go copies them there", async () => {
  await renderAll();
  const people = row("People").element();
  await carryOver(DOWNLOADS, people);
  await expect.element(ghost("Copy 2 files to People")).toBeVisible();
  await expect.poll(() => people.className).toContain("inset-ring-move-ink");

  await recording(async (calls) => {
    await emit("tauri://drag-drop", { paths: DOWNLOADS, position: over(people) });
    await expect
      .poll(() => calls.find(([cmd]) => cmd === "drop_files")?.[1])
      .toEqual({
        folderId: 5,
        paths: DOWNLOADS,
      });
  });
  await expect.element(page.getByText("Copied 2 files to People.")).toBeVisible();
  await expect.poll(() => heldBy("People")).toMatch(/^2 files/);
  await expect.poll(() => document.body.textContent).not.toContain("Copy 2 files to People");
});

test("a row that will not take them says why, and letting go there copies nothing", async () => {
  await renderAll();
  const cases: [string[], string | RegExp, string][] = [
    [DOWNLOADS, /^Trash$/, "Only Delete sends to the Trash"],
    [DOWNLOADS, "Archive offline", "Archive is offline"],
    [["D:\\Pictures\\Trips\\Cairo\\pyramid.jpg"], "Cairo", "Already in Cairo"],
    [["D:\\Pictures\\Trips"], "Cairo", "Trips cannot go inside itself"],
  ];
  await recording(async (calls) => {
    for (const [paths, name, why] of cases) {
      const at = row(name).element();
      await carryOver(paths, at);
      await expect.element(ghost(why)).toBeVisible();
      expect(at.className).not.toContain("inset-ring-move-ink");
      expect(getComputedStyle(at.firstElementChild as Element).opacity).toBe("0.55");
      await emit("tauri://drag-drop", { paths, position: over(at) });
    }
    expect(calls.some(([cmd]) => cmd === "drop_files")).toBe(false);
  });
});

test("a folder's grid takes them as its row does, ringed, and copies into the folder it shows", async () => {
  await renderAll();
  const grid = document.querySelector("[data-drop=grid]");
  if (!grid) throw new Error("no grid");
  const folder = ["C:\\Users\\Ana\\Downloads\\Alexandria"];
  await carryOver(folder, grid);
  await expect.element(ghost("Copy 1 folder to Cairo")).toBeVisible();
  const ring = () => document.querySelector("[data-grid-lit]");
  await expect.poll(() => ring()?.className).toContain("inset-ring-move-ink");

  await emit("tauri://drag-drop", { paths: folder, position: over(grid) });
  await expect.element(page.getByText("Copied Alexandria to Cairo.")).toBeVisible();
  expect(ring()).toBeNull();
});

test("resting near the tree's foot or top scrolls it, a row's height a second, as a move's drag does", async () => {
  await page.viewport(1200, 800);
  render(
    <>
      <nav style={{ width: 260, height: 160, overflow: "auto" }}>
        <Navigation />
      </nav>
      <Drops />
    </>,
  );
  await expect.element(row("People")).toBeInTheDocument();
  const scroller = document.querySelector("nav");
  if (!scroller) throw new Error("no tree");
  const box = scroller.getBoundingClientRect();
  const rowHeight = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue("--spacing-row"),
  );
  const edge = rowHeight * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const scale = window.devicePixelRatio;
  const at = (y: number) => ({ x: (box.left + 40) * scale, y: y * scale });

  // One event and then stillness: Explorer says nothing while the pointer rests.
  await emit("tauri://drag-enter", { paths: DOWNLOADS, position: at(box.bottom - edge / 2) });
  await expect.poll(() => scroller.scrollTop, { timeout: 3000 }).toBeGreaterThan(edge / 4);
  const started = await frames(1);
  const from = scroller.scrollTop;
  const ended = await frames(30);
  const speed = (scroller.scrollTop - from) / ((ended - started) / 1000);
  expect(speed).toBeGreaterThan(edge / 3);
  expect(speed).toBeLessThan(edge * 2);

  await emit("tauri://drag-over", { position: at(box.top + edge / 2) });
  await expect.poll(() => scroller.scrollTop, { timeout: 5000 }).toBe(0);

  await emit("tauri://drag-leave", null);
  await emit("tauri://drag-enter", { paths: DOWNLOADS, position: at(box.bottom - edge / 2) });
  await expect.poll(() => scroller.scrollTop).toBeGreaterThan(0);
  await emit("tauri://drag-leave", null);
  const left = scroller.scrollTop;
  await frames(20);
  expect(scroller.scrollTop).toBe(left);
});

test("a copy under way has its own line at the foot, and its dismiss cancels it", async () => {
  await renderAll();
  const progress: Progress = {
    phase: "idle",
    pending: 0,
    running: 0,
    failed: 0,
    completed: 0,
    copies: [{ jobId: 7, folderId: 5, to: "People", done: 108, whole: 1200 }],
    exports: [],
    moves: [],
    deletes: [],
    walks: 0,
    walkedSource: null,
    thumbed: [],
  };
  await emit("job-progress", progress);
  await expect.element(page.getByText("Copying to People…")).toBeVisible();
  await expect.element(page.getByText("9%")).toBeVisible();
  await expect
    .element(page.getByTitle("Copying to People · 1,092 of 1,200 left"))
    .toBeInTheDocument();

  await recording(async (calls) => {
    await page.getByRole("button", { name: "Cancel Copy" }).click();
    expect(calls).toContainEqual(["cancel_copy", { jobId: 7 }]);
  });
  await emit("job-progress", { ...progress, copies: [] });
  await expect.poll(() => document.body.textContent).not.toContain("Copying to People");
});

test("a copy's reports recount navigation once, a window after they start", async () => {
  await renderAll();
  const progress: Progress = {
    phase: "working",
    pending: 0,
    running: 1,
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
  const copying = (done: number) => [{ jobId: 9, folderId: 5, to: "People", done, whole: 40 }];
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  await recording(async (calls) => {
    const recounts = () => calls.filter(([cmd]) => cmd === "library_totals").length;
    const started = performance.now();
    for (let done = 1; done <= 5; done++) {
      await emit("job-progress", { ...progress, copies: copying(done) });
      await pause(RELOAD_WINDOW_MS / 10);
    }
    expect(recounts()).toBe(0);
    await expect.poll(recounts, { timeout: RELOAD_WINDOW_MS * 2 }).toBe(1);
    expect(performance.now() - started).toBeGreaterThanOrEqual(RELOAD_WINDOW_MS - 20);
    await pause(RELOAD_WINDOW_MS / 2);
    expect(recounts()).toBe(1);
  });
  await emit("job-progress", { ...progress, phase: "idle", running: 0 });
});

test("with several sorting sources a drop on the Sorting Box asks which, as a paste does", async () => {
  const every = await listSources();
  const incoming = every.find((source) => source.kind === "sorting");
  if (!incoming) throw new Error("the mock has no sorting source");
  const cards = { ...incoming, id: 9, title: "Cards", root: "E:\\Cards", rootFolderId: 99 };
  await recording(
    async () => {
      resetIndex();
      await loadIndex();
      openFolders([1, 4]);
      render(<PickHost />);
      await renderAll();
      const sorting = row(/^Sorting Box/).element();
      await carryOver(DOWNLOADS, sorting);
      await emit("tauri://drag-drop", { paths: DOWNLOADS, position: over(sorting) });
      const pick = page.getByRole("menu", { name: /^Copy 2 \w+ Into$/ });
      await expect.element(pick).toBeVisible();
      expect(
        [...pick.element().querySelectorAll("[role=menuitem]")].map((one) =>
          one.textContent?.replace(/[\uE000-\uF8FF]/g, ""),
        ),
      ).toEqual(["Sorting BoxIncoming", "Sorting BoxCards"]);
    },
    (cmd) => (cmd === "list_sources" ? [...every, cards] : undefined),
  );
});

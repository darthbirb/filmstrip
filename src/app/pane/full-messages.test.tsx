import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../../dev/places";
import { folderItems, undoLast } from "../../ipc/commands";
import { App } from "../App";
import { type FootNews, setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { showReport } from "../undo/report-store";
import { waitFor } from "./bars";
import { getFullScreen, setFullScreen } from "./full-screen";
import { showInPane } from "./pane-store";

// What the foot of navigation and the messages over the grid say, said over the picture in full
// screen. Only the app's own waits are faked, as for the bars.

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
  showReport(null);
  updatePreferences({ details: false, hidden: { nav: false, pane: false } });
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  await page.viewport(1280, 800);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  setNews(null);
  showReport(null);
  setFullScreen(false);
  showInPane(null);
});

const pane = () => page.getByRole("complementary", { name: "Pane" });
const area = () => pane().getByRole("group", { name: "Zoom" });
const messages = () => document.querySelector<HTMLElement>("aside [data-messages]");
const passing = () => document.querySelector<HTMLElement>('[data-bars="message"]');
const moveTo = (x: number, y: number) =>
  userEvent.hover(page.elementLocator(document.body), { position: { x, y } });
const middle = () => moveTo(window.innerWidth / 2, window.innerHeight / 2);
const pause = (token = "--linger") => vi.advanceTimersByTime(waitFor(token));

async function entered(name = "pyramid.jpg") {
  await render(<App />);
  const item = (await folderItems(6)).find((row) => row.diskName === name);
  showInPane(item?.id ?? null, CAIRO);
  await expect.element(area()).toBeVisible();
  await middle();
  await userEvent.keyboard("{F11}");
  await expect.element(area()).toHaveFocus();
}

test("a delete says so over the picture for a while, and again with the bars, with its Undo", async () => {
  await entered();
  await userEvent.keyboard("{Delete}");
  await expect.element(pane().getByRole("img", { name: "sphinx.jpg" })).toBeVisible();
  const undo = pane().getByRole("button", { name: "Undo" });
  await expect.element(undo).toBeVisible();
  // Said once: the foot of navigation is behind the picture.
  await expect.poll(() => page.getByRole("button", { name: "Undo" }).elements().length).toBe(1);
  await expect.element(area()).toHaveFocus();

  pause("--linger-message");
  await expect.poll(() => passing()?.inert).toBe(true);
  await moveTo(640, 795);
  await expect.poll(() => passing()?.inert).toBe(false);
  await userEvent.click(undo);
  await expect.element(pane().getByText("pyramid.jpg is back in Cairo.")).toBeVisible();
  expect(getFullScreen()).toBe(true);
  // The button pressed has gone, and the page never has the focus.
  await expect.poll(() => document.activeElement !== document.body).toBe(true);
});

const FAILURES: FootNews[] = [
  { kind: "failed", line: "Could not copy pyramid.jpg." },
  { kind: "binRefused", line: "Could not delete 1 file.", detail: "It is open in another app." },
  { kind: "kept", line: "Could not delete 1 file." },
  { kind: "skipped", line: "1 file could not be removed.", first: null },
  { kind: "keyRefused", line: "Nothing was moved." },
  { kind: "undoFailed", line: "Could not undo the move." },
  { kind: "redoFailed", line: "Could not redo the move." },
  { kind: "refused", refused: { why: "same", clash: null, path: "D:\\Pictures" } },
];

for (const news of FAILURES) {
  test(`${news.kind} stays over the picture whatever the bars do, until it is put away`, async () => {
    await entered();
    setNews(news);
    await expect.poll(messages).not.toBeNull();
    pause("--linger-message");
    pause();
    pause("--linger-message");
    expect(passing()).toBeNull();
    expect(messages()?.closest("[inert]")).toBeNull();
    const { left, right, top, bottom } = (messages() as HTMLElement).getBoundingClientRect();
    expect(left >= 0 && right <= 1280 && top >= 0 && bottom <= 800).toBe(true);
  });
}

test("a failure is put away by its own button, and the focus goes to the picture", async () => {
  await entered();
  setNews({ kind: "failed", line: "Could not copy pyramid.jpg." });
  await userEvent.click(pane().getByRole("button", { name: "Dismiss" }));
  await expect.poll(messages).toBeNull();
  await expect.element(area()).toHaveFocus();
  expect(getFullScreen()).toBe(true);
});

test("a report of what an act left behind stands over the picture, and over the grid once out", async () => {
  await entered();
  showReport({
    sentence: "1 file could not be moved",
    rows: [
      {
        id: 1,
        kind: "file",
        name: "felucca.mp4",
        at: { kind: "outside", dir: "D:\\Pictures" },
        reason: { kind: "offline" },
      },
    ],
  } as Parameters<typeof showReport>[0]);
  const said = page.getByText("1 file could not be moved");
  await expect.element(said).toBeVisible();
  expect(messages()?.contains(said.element())).toBe(true);
  pause("--linger-message");
  pause();
  expect(said.element().closest("[inert]")).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.poll(messages).toBeNull();
  await expect.element(said).toBeVisible();
});

test("a message stands clear of the bar and of the details open under it", async () => {
  updatePreferences({ details: true });
  await entered();
  setNews({ kind: "failed", line: "Could not copy pyramid.jpg." });
  await expect.poll(messages).not.toBeNull();
  await moveTo(640, 4);
  await settled();
  const details = document.querySelector('[data-bars="details"]') as HTMLElement;
  const from = (messages() as HTMLElement).getBoundingClientRect().top;
  expect(details.getBoundingClientRect().height).toBeGreaterThan(50);
  expect(from).toBeGreaterThanOrEqual(details.getBoundingClientRect().bottom - 0.5);
});

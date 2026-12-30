import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { withoutGlyphs } from "../../dev/words";
import { folderItems, setSourceKind } from "../../ipc/commands";
import { Grid } from "../grid/Grid";
import { setNews } from "../navigation/foot-slot";
import { loadIndex, resetIndex } from "../navigation/index-store";
import { Pane } from "../pane/Pane";
import { PaneDetailProvider } from "../pane/pane-detail";
import { showInPane } from "../pane/pane-store";
import { getPlace, type Place, setPlace } from "../place";
import { updatePreferences } from "../preferences";
import { Settings } from "./Settings";
import { closeSettings, openSettings, useSettingsRequest } from "./settings-store";

// Against the dev mock: Pictures is a library source with sphinx.jpg in Trips › Cairo; Incoming
// is the sorting one, holding DSC_0001.jpg.

const CAIRO: Place = {
  kind: "folder",
  sourceId: 1,
  path: [
    { id: 1, title: "Pictures" },
    { id: 4, title: "Trips" },
    { id: 6, title: "Cairo" },
  ],
};

function SettingsFromStore() {
  const request = useSettingsRequest();
  return <Settings open={request !== null} onClose={closeSettings} section={request?.section} />;
}

function Harness() {
  return (
    <PaneDetailProvider>
      <div style={{ display: "flex", width: 1100, height: 760 }}>
        <div style={{ width: 700, height: 600 }}>
          <Grid mode="uniform" />
        </div>
        <aside aria-label="Pane" style={{ display: "flex", flexDirection: "column", width: 400 }}>
          <Pane />
        </aside>
      </div>
      <SettingsFromStore />
    </PaneDetailProvider>
  );
}

/** A row of the details: its caption's value. */
function row(term: string) {
  const caption = [...document.querySelectorAll("dt")].find((dt) => dt.textContent === term);
  return caption?.nextElementSibling as HTMLElement | undefined;
}

const where = () => withoutGlyphs(row("Where")?.textContent ?? "");

/** Sets a source's kind in Settings › Sources, then closes it as a person would. */
async function makeKind(title: string, kind: "Library" | "Sorting") {
  openSettings({ section: "sources" });
  const section = page.getByRole("region", { name: "Sources" });
  await section.getByRole("button", { name: new RegExp(`^Kind of ${title}:`) }).click();
  await section.getByRole("option", { name: kind }).click();
  await expect
    .element(section.getByRole("button", { name: `Kind of ${title}: ${kind}`, exact: true }))
    .toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(section).not.toBeInTheDocument();
}

const tile = (name: string) => page.getByRole("button", { name, exact: true });

beforeEach(async () => {
  await setSourceKind(1, "library");
  await setSourceKind(2, "sorting");
  closeSettings();
  setNews(null);
  showInPane(null);
  updatePreferences({ details: true });
  resetIndex();
  await loadIndex();
  setPlace(CAIRO);
  await page.viewport(1200, 800);
});

test("the pane's Where follows its source into the Sorting Box and out again", async () => {
  const sphinx = (await folderItems(6)).find((one) => one.diskName === "sphinx.jpg");
  if (!sphinx) throw new Error("the mock has no sphinx.jpg in Cairo");
  showInPane(sphinx.id, CAIRO);
  await render(<Harness />);
  await expect.poll(where).toBe("PicturesTripsCairo");

  await makeKind("Pictures", "Sorting");
  await expect.poll(where).toBe("Sorting BoxPicturesTripsCairo");

  await makeKind("Pictures", "Library");
  await expect.poll(where).toBe("PicturesTripsCairo");
});

test("an open Sorting Box gains a source that joins it and loses one that leaves", async () => {
  setPlace({ kind: "sorting" });
  await render(<Harness />);
  await expect.element(tile("DSC_0001.jpg")).toBeVisible();
  expect(tile("sphinx.jpg").query()).toBeNull();

  await makeKind("Pictures", "Sorting");
  await expect.element(tile("sphinx.jpg")).toBeVisible();
  await expect.element(tile("DSC_0001.jpg")).toBeVisible();

  await makeKind("Incoming", "Library");
  await expect.poll(() => tile("DSC_0001.jpg").query()).toBeNull();
  await expect.element(tile("sphinx.jpg")).toBeVisible();
});

test("a folder open in a source that joins the Sorting Box goes there, and to the source's own folder when it leaves", async () => {
  await render(<Harness />);
  await expect.element(tile("sphinx.jpg")).toBeVisible();

  await makeKind("Pictures", "Sorting");
  await expect.poll(getPlace).toEqual({ kind: "sorting" });

  setPlace(CAIRO);
  await makeKind("Pictures", "Library");
  await expect
    .poll(getPlace)
    .toEqual({ kind: "folder", sourceId: 1, path: [{ id: 1, title: "Pictures" }] });
});

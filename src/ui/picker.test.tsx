import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { Picker } from "./Picker";

test("a long picker stops half a rem clear of the window's edges, and its list scrolls", async () => {
  await page.viewport(800, 480);
  const rows = Array.from({ length: 60 }, (_, id) => ({
    id,
    label: `Folder ${id}`,
    glyph: "folder" as const,
    depth: 0,
  }));
  const nothing = () => undefined;
  await render(
    <Picker
      label="Move to…"
      placeholder="Folder"
      anchor={{ x: 40, y: 40 }}
      sections={[{ rows }]}
      filter=""
      onFilter={nothing}
      onPick={nothing}
      onToggle={nothing}
      onClose={nothing}
    />,
  );
  const picker = page.getByRole("dialog", { name: "Move to…" });
  await expect.element(picker).toBeVisible();
  expect(picker.element().getBoundingClientRect().height).toBeCloseTo(480 - 16, 0);
  const list = page.getByRole("listbox", { name: "Move to…" }).element();
  expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
});

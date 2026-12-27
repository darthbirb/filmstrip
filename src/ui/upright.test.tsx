import { expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { FirstFit } from "./FirstFit";
import { Figures } from "./Upright";

// Two figures side by side have a short line between them, never a symbol. DESIGN.md "Shapes".

test("figures stand either side of an upright line, read as a pause", async () => {
  const screen = await render(
    <p>
      <Figures parts={["384 files", null, "2.9 GB", ""]} />
    </p>,
  );
  const line = screen.container.querySelectorAll(".upright");
  expect(line).toHaveLength(1);
  const { width, height } = (line[0] as Element).getBoundingClientRect();
  expect(width).toBe(2);
  expect(height).toBeGreaterThan(8);
  expect(line[0]?.getAttribute("aria-hidden")).toBe("true");
  expect(screen.container.textContent).toBe("384 files, 2.9 GB");
});

test("a line that gives way measures the uprights it is drawn with", async () => {
  const texts = [["1,204 files", "38 GB"], ["1,204", "38 GB"], ["1,204"]];
  const wide = await render(
    <p style={{ display: "inline-block" }}>
      <Figures parts={texts[0] ?? []} />
    </p>,
  );
  // Measured before the font is in, it would be another font's width.
  await document.fonts.load("500 16px Archivo", "1,204 files");
  await document.fonts.ready;
  const needs = (wide.container.firstElementChild as Element).getBoundingClientRect().width;
  const shown = async (width: number) => {
    const screen = await render(
      <p style={{ display: "flex", width }}>
        <FirstFit texts={texts} className="flex-1" />
      </p>,
    );
    return screen.container.textContent;
  };
  expect(await shown(Math.ceil(needs))).toBe("1,204 files, 38 GB");
  expect(await shown(Math.floor(needs) - 4)).toBe("1,204, 38 GB");
});

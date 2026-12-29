import { expect, test } from "vitest";
import { render } from "vitest-browser-react";

import { FirstFit } from "./FirstFit";
import { Figures, WrappedFigures } from "./Upright";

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

test("figures over several lines have a line between each two, and none where a line starts", async () => {
  const parts = ["4000 × 3000", null, "12:34:56", "999.9 MB", "MP4", "H264"];
  for (const width of [400, 200, 130]) {
    const { container, unmount } = await render(
      <div style={{ width }}>
        <WrappedFigures parts={parts} />
      </div>,
    );
    const edge = (container.firstElementChild as Element).getBoundingClientRect().left;
    const rows = new Map<number, number[]>();
    for (const line of container.querySelectorAll(".upright")) {
      const { left, top, right } = line.getBoundingClientRect();
      const seen = rows.get(Math.round(top)) ?? [];
      rows.set(Math.round(top), right > edge ? [...seen, left] : seen);
    }
    const seen = [...rows.values()].reduce((sum, row) => sum + row.length, 0);
    expect(rows.size).toBeGreaterThan(width === 400 ? 0 : 1);
    expect(seen, `${width}px`).toBe(5 - rows.size);
    expect(container.textContent).toBe("4000 × 3000, 12:34:56, 999.9 MB, MP4, H264");
    await unmount();
  }
});

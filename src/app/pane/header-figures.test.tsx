import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { settled } from "../../dev/places";
import { Facts } from "../../ui/Facts";
import { StepButton } from "../../ui/StepButton";
import { WrappedFigures } from "../../ui/Upright";
import { HeaderFigures } from "./HeaderFigures";

afterEach(() => {
  delete document.documentElement.dataset.theme;
});

const PARTS = ["20000 × 10000", "12:34:56", "999.9 MB"];

test("with no room for them all the header's last figures go first, and are still read", async () => {
  await document.fonts.load("700 13px Archivo", PARTS.join(""));
  const seen: string[] = [];
  for (const width of [320, 200, 110]) {
    const { container, unmount } = await render(
      <div className="flex font-bold text-ui tabular-nums" style={{ width }}>
        <HeaderFigures parts={PARTS} />
      </div>,
    );
    const row = container.querySelector(".truncate") as HTMLElement;
    const drawn = row.firstElementChild as HTMLElement;
    await expect.poll(() => row.scrollWidth - row.clientWidth).toBeLessThanOrEqual(0);
    expect(drawn.textContent).toBe(PARTS.join(", "));
    const hidden = [...drawn.querySelectorAll(".sr-only")].filter(
      (one) => one.textContent !== ", ",
    );
    seen.push(hidden.map((one) => one.textContent).join());
    await unmount();
  }
  expect(seen).toEqual(["", ", 999.9 MB", ", 12:34:56, 999.9 MB"]);
});

const lightness = (colour: string) => {
  const [r = 0, g = 0, b = 0] = (colour.match(/[\d.]+/g) ?? []).map((one) => {
    const part = Number(one) / 255;
    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

for (const theme of ["dark", "light", "black"] as const) {
  test(`in ${theme} the figures in the details are told from the pane, on no plate of their own`, async () => {
    document.documentElement.dataset.theme = theme;
    const screen = await render(
      <div className="bg-panel">
        <Facts facts={[["File", <WrappedFigures key="file" parts={PARTS} />]]} />
      </div>,
    );
    const ground = getComputedStyle(screen.container.firstElementChild as Element).backgroundColor;
    for (const part of PARTS) {
      const figure = screen.getByText(part, { exact: true }).element();
      const { color, backgroundColor } = getComputedStyle(figure);
      expect(backgroundColor).toBe("rgba(0, 0, 0, 0)");
      const [high = 0, low = 0] = [lightness(color), lightness(ground)].sort((a, b) => b - a);
      expect((high + 0.05) / (low + 0.05)).toBeGreaterThan(7);
    }
  });
}

test("a step at the strip's end lies flat, and the pointer changes nothing on it", async () => {
  await page.viewport(400, 300);
  const screen = await render(
    <div className="p-4">
      <StepButton side="start" label="Previous" onClick={() => {}} disabled />
    </div>,
  );
  const step = screen.getByRole("button", { name: "Previous" });
  const look = () => {
    const { backgroundColor, boxShadow, color, transform, translate } = getComputedStyle(
      step.element(),
    );
    return [backgroundColor, boxShadow, color, transform, translate].join();
  };
  const rest = look();
  await userEvent.hover(step, { force: true });
  await settled();
  expect(look()).toBe(rest);
});

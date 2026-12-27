import { expect } from "vitest";
import { page, userEvent } from "vitest/browser";

/** What a row of navigation holds, as its menu says over its options; the menu is shut again. */
export async function heldBy(row: string) {
  await page.getByRole("treeitem", { name: row, exact: true }).click({ button: "right" });
  const menu = page.getByRole("menu", { name: row });
  await expect.element(menu).toBeVisible();
  const [, ...lines] = [...menu.element().querySelectorAll("p")].map((line) => line.textContent);
  await userEvent.keyboard("{Escape}");
  await expect.element(menu).not.toBeInTheDocument();
  return lines.join("; ");
}

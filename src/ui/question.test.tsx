import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { type Answer, Question } from "./Question";

const answers = (names: string[], chosen: string[] = []): Answer[] =>
  names.map((name) => ({
    id: name,
    label: `Move Files to ${name}`,
    short: name,
    onChoose: () => chosen.push(name),
  }));

function Asked({ width, names, chosen }: { width: string; names: string[]; chosen?: string[] }) {
  return (
    <div style={{ width }}>
      <Question
        sentence="Lisbon holds 214 files. Where should they go?"
        choices={answers(names, chosen)}
        choiceGlyph="sortingBox"
        fold="Move Files to…"
        last={{ label: "Delete Files Too", onChoose: () => chosen?.push("the Trash") }}
        box={{ label: "Move Without Asking Next Time", checked: false, onChange: () => {} }}
        onDismiss={() => undefined}
      />
    </div>
  );
}

const shown = (screen: Awaited<ReturnType<typeof render>>) =>
  screen
    .getByRole("button")
    .elements()
    .filter((button) => !button.closest("[inert]"))
    .map(
      (button) =>
        button.getAttribute("aria-label") ?? button.querySelector("[data-label]")?.textContent,
    );

test("while every answer fits beside the trash, each is its own button", async () => {
  const screen = await render(<Asked width="40rem" names={["Inbox", "Cards"]} />);
  await expect
    .element(screen.getByText("Lisbon holds 214 files. Where should they go?"))
    .toBeVisible();
  expect(shown(screen)).toEqual([
    "Cancel",
    "Move Files to Inbox",
    "Move Files to Cards",
    "Delete Files Too",
  ]);
  await expect.element(screen.getByRole("checkbox")).not.toBeChecked();
});

test("a double click on an answer gives it once, and the keyboard gives it each time", async () => {
  const chosen: string[] = [];
  const screen = await render(<Asked width="40rem" names={["Inbox"]} chosen={chosen} />);
  const move = screen.getByRole("button", { name: "Move Files to Inbox" });
  await move.dblClick({ delay: 100 });
  expect(chosen).toEqual(["Inbox"]);
  await userEvent.keyboard("{Enter}{Enter}");
  expect(chosen).toEqual(["Inbox", "Inbox", "Inbox"]);
  await screen.getByRole("button", { name: "Delete Files Too" }).dblClick({ delay: 100 });
  expect(chosen).toEqual(["Inbox", "Inbox", "Inbox", "the Trash"]);
});

test("the moment they do not, all of them fold into one, whose menu names each", async () => {
  const chosen: string[] = [];
  const names = ["Inbox", "Cards", "Phone", "Camera", "Studio", "Desktop"];
  const screen = await render(<Asked width="26rem" names={names} chosen={chosen} />);
  await expect.poll(() => shown(screen)).toEqual(["Cancel", "Move Files to…", "Delete Files Too"]);

  await screen.getByRole("button", { name: "Move Files to…" }).click();
  const menu = screen.getByRole("menu", { name: "Move Files to…" });
  await expect.element(menu).toBeVisible();
  const rows = menu.getByRole("menuitem").elements();
  expect(rows.map((row) => row.querySelector(".truncate")?.textContent)).toEqual(names);
  await userEvent.keyboard("{ArrowDown}{Enter}");
  expect(chosen).toEqual(["Cards"]);
});

test("a fold that still does not fit side by side takes a line for each answer", async () => {
  const screen = await render(<Asked width="14rem" names={["Inbox", "Cards", "Phone"]} />);
  await expect.poll(() => shown(screen)).toEqual(["Cancel", "Move Files to…", "Delete Files Too"]);
  const [fold, trash] = ["Move Files to…", "Delete Files Too"].map((name) =>
    screen.getByRole("button", { name }).element().getBoundingClientRect(),
  );
  expect(trash?.top).toBeGreaterThan(fold?.bottom ?? 0);
  expect(trash?.left).toBe(fold?.left);
});

test("one answer stands alone under why it is asked, over the files it is about", async () => {
  let open = true;
  const screen = await render(
    <div style={{ width: "40rem" }}>
      <Question
        sentence="3 of 15 files are on a drive with no Recycle Bin"
        detail="Permanently delete them, 412 MB? Undo cannot bring them back."
        last={{ label: "Delete Permanently", onChoose: () => undefined }}
        files={{ open, onToggle: () => (open = !open), list: <span>MVI_0007.mov</span> }}
        dismiss="Cancel"
        onDismiss={() => undefined}
      />
    </div>,
  );
  await expect
    .element(screen.getByText("Permanently delete them, 412 MB? Undo cannot bring them back."))
    .toBeVisible();
  await expect.element(screen.getByText("MVI_0007.mov")).toBeVisible();
  expect(shown(screen)).toEqual(["Hide Files", "Cancel", "Delete Permanently"]);

  await screen.rerender(
    <div style={{ width: "40rem" }}>
      <Question sentence="Nothing was deleted" dismiss="Dismiss" onDismiss={() => undefined} />
    </div>,
  );
  expect(shown(screen)).toEqual(["Dismiss"]);
});

test("nothing in a question can be scrolled sideways, though what measures its answers is wider", async () => {
  const names = ["Inbox", "Cards", "Phone", "Camera"];
  for (const width of ["14rem", "26rem", "60rem"]) {
    const screen = await render(<Asked width={width} names={names} />);
    const measured = screen.container.querySelector("[inert]") as Element;
    if (width === "14rem")
      expect(measured.scrollWidth).toBeGreaterThan(
        screen.container.querySelector("section")?.clientWidth ?? 0,
      );
    for (const one of screen.container.querySelectorAll("section, section :not([inert] *)")) {
      one.scrollLeft = 1000;
      expect(one.scrollLeft, `${width}: ${one.className}`).toBe(0);
    }
    await screen.unmount();
  }
});

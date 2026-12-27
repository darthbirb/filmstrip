import { useState } from "react";
import { beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { onTop, settled, watchPlaces } from "../dev/places";
import { Button } from "./Button";
import { Dropdown } from "./Dropdown";
import { ContextMenu, Menu, type MenuAnchor } from "./Menu";
import { Picker } from "./Picker";
import { Question } from "./Question";

// What opens from a raised button keeps its place while the button moves. DESIGN.md "Elevation & Depth".

const none = () => undefined;
const GROUPS = [[{ id: "rename", label: "Rename", onSelect: none }]];
const OPTIONS = [
  { value: "a", label: "Name" },
  { value: "b", label: "Date" },
];

function Opener({ kind }: { kind: "menu" | "picker" }) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const close = () => setAnchor(null);
  return (
    <>
      <Button onClick={(event) => setAnchor({ element: event.currentTarget })}>Opener</Button>
      {anchor && kind === "menu" && (
        <ContextMenu label="Rows" groups={GROUPS} anchor={anchor} onClose={close} />
      )}
      {anchor && kind === "picker" && (
        <Picker
          label="Places"
          placeholder="Find"
          sections={[{ rows: [{ id: 1, label: "Cairo", glyph: "source", depth: 0 }] }]}
          filter=""
          anchor={anchor}
          onFilter={none}
          onPick={none}
          onToggle={none}
          onClose={close}
        />
      )}
    </>
  );
}

const CASES = {
  "a dropdown": <Dropdown label="Opener" options={OPTIONS} value="a" onChange={none} />,
  "a dropdown met at its end": (
    <Dropdown label="Opener" align="end" options={OPTIONS} value="a" onChange={none} />
  ),
  "a menu": <Menu label="Opener" glyph="more" groups={GROUPS} />,
  "a menu met at its start": <Menu label="Opener" glyph="more" align="start" groups={GROUPS} />,
  "a menu a button opens": <Opener kind="menu" />,
  "a picker": <Opener kind="picker" />,
  "a question's folded answers": (
    <div style={{ width: 260 }}>
      <Question
        sentence="Delete Cairo?"
        fold="Opener"
        choiceGlyph="moveTo"
        choices={["Move its files to Trips", "Move its files to the Sorting Box"].map((label) => ({
          id: label,
          label,
          short: label,
          onChoose: none,
        }))}
        onDismiss={none}
      />
    </div>
  ),
};

const clear = () => page.getByTestId("clear");
const opener = () => page.getByRole("button", { name: /^Opener/ });
beforeEach(async () => {
  await page.viewport(900, 700);
});

test.each(Object.entries(CASES))(
  "%s stays where it opened while its button lifts, goes down and settles",
  async (_name, control) => {
    await render(
      <div style={{ padding: 120 }}>
        <div data-testid="clear" style={{ position: "fixed", left: 600, top: 600, width: 40 }}>
          Clear
        </div>
        {control}
      </div>,
    );
    await userEvent.hover(clear());
    await settled();
    // Opened from the keyboard with the button at rest: the place it belongs.
    (opener().element() as HTMLElement).focus();
    let stop = watchPlaces();
    await userEvent.keyboard("{Enter}");
    await expect.poll(onTop).not.toBeNull();
    await settled();
    const rest = stop();
    expect(rest).toHaveLength(1);
    await userEvent.keyboard("{Escape}");
    await expect.poll(onTop).toBeNull();
    await settled();

    for (const delay of [0, 200]) {
      stop = watchPlaces();
      await userEvent.hover(opener());
      await userEvent.click(opener(), { delay });
      await expect.poll(onTop).not.toBeNull();
      await userEvent.hover(clear());
      await settled();
      await userEvent.hover(opener(), { force: true });
      await settled();
      await userEvent.hover(clear());
      await settled();
      await userEvent.keyboard("{Escape}");
      await expect.poll(onTop).toBeNull();
      await settled();
      expect(stop()).toEqual(rest);
    }
  },
);

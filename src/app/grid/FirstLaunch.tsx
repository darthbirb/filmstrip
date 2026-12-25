import type { SourceKind } from "../../ipc/bindings/SourceKind";
import { Beginning } from "../../ui/Beginning";
import { addFolder, useAdding } from "../navigation/add-source";
import { getPlace } from "../place";

/** The grid of a library with no sources: what to do first, and the two ways in. Artboards › Sources, first. */
export function FirstLaunch() {
  const adding = useAdding();
  return (
    <Beginning
      glyph="folders"
      title="No Sources Yet"
      lead="Add a folder of pictures and videos to start. Your files stay where they are, on this computer."
      short="Your files stay where they are."
      waiting={adding}
      ways={[
        {
          label: "Add Source…",
          glyph: "plus",
          line: "For a folder you keep. It opens in Library as it is on disk, folders and all.",
          onClick: () => void addFirst("library"),
        },
        {
          label: "Add Sorting Source…",
          glyph: "plus",
          line: "For a folder new files land in, like Downloads. They wait in the Sorting Box until you move them.",
          onClick: () => void addFirst("sorting"),
        },
      ]}
    />
  );
}

/** The two ways in go as the first source opens, so the focus goes to the grid that took their place. */
async function addFirst(kind: SourceKind) {
  await addFolder(kind);
  if (getPlace() === null) return;
  const grid = document.querySelector<HTMLElement>('[data-drop="grid"]');
  const now = document.activeElement;
  if (now === null || now === document.body || grid?.contains(now)) {
    grid?.focus({ preventScroll: true });
  }
}

import { RailButton } from "../../ui/RailButton";
import type { TreeRow } from "../../ui/Tree";
import { type Place, setPlace, usePlace } from "../place";
import { useIndex } from "./index-store";
import { selectedRowId, sortingRow, TRASH_ROW } from "./shared";

/** Folded, navigation keeps the app's own two places. Folders do not come: a slice of a tree is a worse tree. */
export function Rail() {
  const { sources } = useIndex();
  const place = usePlace();
  const at = selectedRowId(place);
  const quiet = sources?.length === 0;
  const places: [TreeRow, Place][] = [
    [sortingRow(sources ?? []), { kind: "sorting" }],
    [TRASH_ROW, { kind: "trash" }],
  ];

  return (
    <>
      {places.map(([row, target]) => (
        <RailButton
          key={row.id}
          glyph={row.glyph ?? "folder"}
          label={row.label}
          count={row.waiting || undefined}
          filled
          selected={row.id === at}
          disabled={quiet}
          onClick={() => setPlace(target)}
        />
      ))}
    </>
  );
}

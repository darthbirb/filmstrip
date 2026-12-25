import { useSyncExternalStore } from "react";

import type { Refusal } from "../../ipc/bindings/Refusal";
import type { SourceKind } from "../../ipc/bindings/SourceKind";
import { addSource, pickFolder } from "../../ipc/commands";
import { sayFailed, unasked } from "../failure";
import { dirName } from "../undo/lines";
import { loadIndex } from "./index-store";
import { setRefused } from "./refusal-store";

/** One sentence per refusal. Three name the source in the way, because that is what decides what to do next. */
export function refusalSentence(why: Refusal, clash: string | null) {
  switch (why) {
    case "same":
      return `${clash} already reads that folder.`;
    case "inside":
      return `That folder is already inside ${clash}.`;
    case "contains":
      return `That folder contains ${clash}, which Filmstrip already reads.`;
    case "appFolder":
      return "That folder holds Filmstrip’s own files.";
  }
}

let adding = 0;
const listeners = new Set<() => void>();

function count(by: 1 | -1) {
  adding += by;
  for (const listener of listeners) listener();
}

/** Whether a folder is being picked or added, from whichever doorway. */
export function useAdding() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => adding > 0,
  );
}

/**
 * The picker, then the folder. Which doorway was pressed is the kind, so nothing is
 * asked afterwards. DECISIONS.md "Places, not queries".
 */
export async function addFolder(kind: SourceKind) {
  count(1);
  try {
    await pickAndAdd(kind);
  } finally {
    count(-1);
  }
}

async function pickAndAdd(kind: SourceKind) {
  const root = await pickFolder().catch((error: unknown) => {
    sayFailed("Could not open the folder picker.", error);
    return null;
  });
  // A cancelled picker is not an error and is not reported: they know they cancelled.
  if (root === null) return;
  const outcome = await addSource(root, kind).catch((error: unknown) => {
    sayFailed(`Could not add ${dirName(root)}.`, error);
    return null;
  });
  if (!outcome) return;
  if (outcome.kind === "refused") {
    setRefused({ why: outcome.why, clash: outcome.clash, path: root });
    return;
  }
  setRefused(null);
  await loadIndex().catch(unasked);
}

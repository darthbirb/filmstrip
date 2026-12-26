import { emit } from "@tauri-apps/api/event";
import type { Progress } from "../../ipc/bindings/Progress";
import { failures, walkingSource } from "./controls";
import type { Handlers } from "./library";
import { cancelMoves, deleting, exporting, moving, state } from "./state";

/** How long a move, or an undo or redo moving files, takes over each file. */
export const MOVE_STEP_MS = 900;

/** The walk and every job's line, as `index_progress` answers. */
function progress(): Progress {
  const drawn = walkingSource();
  const walkedSource = state.walkedSource ?? drawn;
  const walking = walkedSource !== null;
  const making = state.thumbsLeft > 0;
  return {
    phase: walking ? "walking" : making ? "working" : "idle",
    pending: drawn === null ? Math.max(state.thumbsLeft - 1, 0) : 4119,
    running: (walking ? 1 : 0) + (making ? 1 : 0),
    failed: failures().length,
    completed: state.completed + (drawn === null ? 0 : 2526),
    copies: [],
    exports: [...exporting.values()],
    moves: [...moving.values()],
    deletes: [...deleting.values()],
    walks: state.walks,
    walkedSource,
    thumbed: [],
  };
}

let previous = "";

/**
 * Tells the app how the jobs stand, and says nothing when that has not changed since it last did,
 * as `next_report` in `jobs/queue.rs`: the walk of a source is one report however long it takes.
 */
export function sendProgress() {
  const now = progress();
  const thumbed = state.thumbed.splice(0);
  if (thumbed.length === 0 && JSON.stringify(now) === previous) return;
  previous = JSON.stringify(now);
  void emit("job-progress", { ...now, thumbed });
}

export const commands: Handlers = {
  start_index: () => null,
  index_progress: (): Progress => progress(),
  index_failures: () => failures(),
  retry_failed_jobs: () => 0,
  cancel_move: ({ jobId }) => {
    const cancel = cancelMoves.get(jobId as number);
    if (!cancel) return false;
    cancel();
    return true;
  },
};

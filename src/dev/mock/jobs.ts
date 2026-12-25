import { emit } from "@tauri-apps/api/event";
import type { Progress } from "../../ipc/bindings/Progress";
import { failures, walkingSource } from "./controls";
import type { Handlers } from "./library";
import { cancelMoves, deleting, exporting, moving, state } from "./state";

/** How long a move, or an undo or redo moving files, takes over each file. */
export const MOVE_STEP_MS = 900;

/** The walk and every job's line, as `index_progress` answers. */
function progress(): Progress {
  const { walk } = state;
  const walkedSource = walk?.sourceId ?? walkingSource();
  const walking = walkedSource !== null;
  return {
    phase: walking ? "walking" : "idle",
    pending: walk?.left ?? (walking ? 4119 : 0),
    running: walking ? 1 : 0,
    failed: failures().length,
    completed: walk?.read ?? (walking ? 2526 : 0),
    copies: [],
    exports: [...exporting.values()],
    moves: [...moving.values()],
    deletes: [...deleting.values()],
    walks: state.walks,
    walkedSource,
    thumbed: [],
  };
}

/** Tells the app how the jobs stand, as the Rust side does after each step. */
export function sendProgress() {
  void emit("job-progress", progress());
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

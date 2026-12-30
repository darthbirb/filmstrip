import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { AppError } from "../../ipc/commands";
import { commands as backups } from "./backups";
import { commands as bin } from "./bin";
import { failureOf } from "./controls";
import { commands as copy } from "./copy";
import { commands as exports } from "./export";
import { commands as jobs } from "./jobs";
import { commands as journal } from "./journal";
import { type Args, drawn, type Handlers } from "./library";
import { commands as search } from "./search";
import { commands as sources } from "./sources";
import { commands as tags } from "./tags";
import { commands as ownWindow } from "./window";

export { stopWalk } from "./walk";
export { fillOutside, windowFilled } from "./window";

// The dev mock: every area's commands in one map, answered through Tauri's own mocks.
// DEVELOPMENT.md "Seeing the app".

export {
  emptyOutside,
  failCommand,
  failRedo,
  failUndo,
  forgetOnRestore,
  holdBack,
  holdOpen,
  makeOutside,
  onDriveWithoutBin,
  refuseDeleting,
  refuseRecycling,
  resetBackups,
  resetBin,
  stopRedoAfter,
} from "./controls";

/** One map of every area's commands; a command two areas answer throws. */
export function assemble(...areas: Handlers[]): Handlers {
  const commands: Handlers = {};
  for (const area of areas) {
    for (const [name, handler] of Object.entries(area)) {
      if (Object.hasOwn(commands, name)) {
        throw new Error(`the dev mock answers the command "${name}" twice`);
      }
      commands[name] = handler;
    }
  }
  return commands;
}

const COMMANDS = assemble(sources, journal, search, tags, copy, exports, jobs, backups, bin);

mockWindows("main");
// Events are the mock's own, so the copies it makes can say how they ended.
mockIPC(
  (cmd, payload) => {
    const plugin = cmd.startsWith("plugin:");
    const command = plugin ? ownWindow[cmd] : COMMANDS[cmd];
    if (!command && plugin) return undefined;
    if (!command) throw new Error(`the dev mock does not know the command "${cmd}"`);
    const reason = failureOf(cmd);
    if (reason) return Promise.reject<AppError>({ kind: "io", reason });
    return command((payload ?? {}) as Args);
  },
  { shouldMockEvents: true },
);
// Tauri's own mock would turn each path into an asset URL that nothing here answers.
(
  window as unknown as { __TAURI_INTERNALS__: { convertFileSrc: (path: string) => string } }
).__TAURI_INTERNALS__.convertFileSrc = drawn;

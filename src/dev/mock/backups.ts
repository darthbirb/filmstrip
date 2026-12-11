import { emit } from "@tauri-apps/api/event";
import type { Backup } from "../../ipc/bindings/Backup";
import type { Forgets } from "../../ipc/bindings/Forgets";
import type { Reason } from "../../ipc/bindings/Reason";
import type { Restored } from "../../ipc/bindings/Restored";
import type { Shelved } from "../../ipc/bindings/Shelved";
import type { Taken } from "../../ipc/bindings/Taken";
import type { AppError } from "../../ipc/commands";
import { toggled } from "./controls";
import { backupsDrawn, type Handlers, invalid, MB } from "./library";
import { state } from "./state";

const BACKUP_STEP_MS = 300;
const unreadable = backupsDrawn()[4]?.name;

function takeBackup(how: Taken): Backup {
  const takenAt = Math.max(Math.floor(Date.now() / 1000), (state.backups[0]?.takenAt ?? 0) + 1);
  return { name: `index-${takenAt}000-${how}.db`, takenAt, how, bytes: 48 * MB, readable: true };
}

function rotateBackups(spare?: string) {
  state.backups = state.backups.filter(
    (backup, at) => at < state.backupsKept || backup.name === spare,
  );
}

function backUpNow(): Promise<Backup | null> {
  if (toggled("backup-refused")) {
    const full: AppError = { kind: "refused", reason: { kind: "diskFull" } };
    return Promise.reject(full);
  }
  return new Promise((resolve) =>
    setTimeout(() => {
      const taken = takeBackup("hand");
      state.backups = [taken, ...state.backups];
      rotateBackups();
      resolve(taken);
    }, BACKUP_STEP_MS * 3),
  );
}

function restoreBackup(name: string): Promise<Restored> | Restored {
  const from = state.backups.find((backup) => backup.name === name);
  if (!from) return invalid() as never;
  if (from.name === unreadable || !from.readable) {
    from.readable = false;
    return { kind: "unreadable", from };
  }
  state.forgetting = null;
  return new Promise((resolve) => {
    let percent = 0;
    const step = () => {
      percent = Math.min(100, percent + 25);
      void emit("restore-progress", percent);
      if (percent < 100) {
        setTimeout(step, BACKUP_STEP_MS);
        return;
      }
      const back = takeBackup("restore");
      state.backups = [back, ...state.backups];
      rotateBackups(name);
      resolve({ kind: "restored", from, back });
    };
    setTimeout(step, BACKUP_STEP_MS);
  });
}

function shelved(): Shelved {
  return {
    backups: state.backups,
    keep: state.backupsKept,
    dir: "D:\\Filmstrip\\data\\backups",
    writing: false,
  };
}

export const commands: Handlers = {
  list_backups: () => shelved(),
  back_up_now: () => backUpNow(),
  restore_backup: ({ name }) => restoreBackup(name as string),
  restore_forgets: (): Promise<Forgets> | Forgets =>
    state.forgetting?.unknown
      ? (invalid() as never)
      : (state.forgetting?.forgets ?? { sources: [], files: 0 }),
  set_backups_kept: ({ kept }) => {
    state.backupsKept = kept as number;
    return null;
  },
  launch_backup_refusal: (): Reason | null => state.launchRefusal,
};

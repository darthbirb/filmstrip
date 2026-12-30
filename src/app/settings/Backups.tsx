import { listen } from "@tauri-apps/api/event";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type { Backup } from "../../ipc/bindings/Backup";
import type { Forgets } from "../../ipc/bindings/Forgets";
import type { Shelved } from "../../ipc/bindings/Shelved";
import {
  backUpNow,
  listBackups,
  restoreBackup,
  restoreForgets,
  setBackupsKept,
} from "../../ipc/commands";
import { formatBytes, formatCounted, formatWhen, midSentence } from "../../lib/format";
import { BackupGroup, BackupRow, RowProgress } from "../../ui/BackupTable";
import { Band } from "../../ui/Band";
import { Bar } from "../../ui/Bar";
import { Button } from "../../ui/Button";
import { Dropdown } from "../../ui/Dropdown";
import { EmptyState } from "../../ui/EmptyState";
import { Line } from "../../ui/Line";
import { PushDown } from "../../ui/PushDown";
import { RowQuestion } from "../../ui/TermTable";
import { Figures, type Wording } from "../../ui/Upright";
import { failed, sayFailed, unasked } from "../failure";
import { libraryChanged } from "../library";
import { setNews } from "../navigation/foot-slot";
import { useWork } from "../navigation/work-store";
import { overlapping } from "../overlapping";
import { whyFailed } from "../undo/lines";
import { howTaken, notBackedUp } from "./backup-words";
import { Rows } from "./Rows";
import { binStays, listed } from "./recycle-words";
import {
  finishRestore,
  type RestoreEnd,
  restoreProgress,
  settingsHeld,
  startRestore,
  takeRestoreEnd,
  useRestore,
} from "./settings-store";

// The index's backups, taken by hand and restored on their row. Artboards › Backing up the index;
// DECISIONS.md "Backing up the index".

const KEPT = [3, 7, 14, 30].map((kept) => ({ value: String(kept), label: String(kept) }));

const Term = ({ children }: { children: ReactNode }) => <span className="text-fg">{children}</span>;

type Said = { kind: "line"; sentence: string } | { kind: "band"; sentence: string; path?: string };

const UNREAD = "Could not read the backups.";

export function Backups() {
  const [shelved, setShelved] = useState<Shelved | null>(null);
  const [writing, setWriting] = useState<number | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [forgets, setForgets] = useState<Forgets | "unknown" | null>(null);
  const { restoring, ended } = useRestore();
  const [said, setSaid] = useState<Said | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const root = useRef<HTMLDivElement>(null);
  const { progress } = useWork();

  const [begin] = useState(overlapping);
  const load = useCallback(() => {
    const { shows, overtaken } = begin();
    return listBackups().then(
      (read) => {
        if (shows()) setShelved(read);
      },
      (error: unknown) => {
        if (!overtaken()) sayFailed(UNREAD, error);
      },
    );
  }, [begin]);
  useEffect(() => {
    void load();
    const heard = listen("backups-changed", load).catch(unasked);
    return () => {
      void heard.then((unlisten) => unlisten?.());
    };
  }, [load]);

  useEffect(() => {
    if (!ended) return;
    takeRestoreEnd();
    setSaid(
      ended.kind === "band"
        ? { kind: "band", sentence: ended.sentence }
        : { kind: "line", sentence: ended.sentence },
    );
    void load().finally(() => setFocus(ended.focus));
  }, [ended, load]);

  useEffect(() => {
    if (focus === null || asking || restoring) return;
    const button = buttons.current.get(focus);
    if (!button && shelved?.backups.some((backup) => backup.name === focus)) return;
    (button ?? root.current)?.focus({ preventScroll: true });
    setFocus(null);
  });

  if (!shelved) return <Head count={[]} onBackUp={() => undefined} />;
  const { backups, keep } = shelved;
  const busy = restoring !== null;

  const backUp = () => {
    if (writing !== null || busy) return;
    setWriting(Math.floor(Date.now() / 1000));
    setSaid(null);
    void backUpNow()
      .catch((error: unknown) =>
        setSaid({ kind: "band", sentence: notBackedUp(whyFailed(error)), path: shelved.dir }),
      )
      .finally(() => {
        setWriting(null);
        void load();
      });
  };

  const restore = (backup: Backup) => {
    setAsking(null);
    setSaid(null);
    void restoreIndex(backup);
  };

  const cancel = (name: string) => {
    setAsking(null);
    setFocus(name);
  };
  const rowKeys = (name: string) => (event: KeyboardEvent) => {
    if (event.key !== "Escape" || asking !== name) return;
    event.preventDefault();
    event.stopPropagation();
    cancel(name);
  };

  const total = backups.reduce((sum, backup) => sum + backup.bytes, 0);
  const count =
    backups.length > 0
      ? [formatCounted(backups.length, "backup"), formatBytes(total)]
      : [formatCounted(0, "backup")];
  const pending = writing ?? (shelved.writing ? Math.floor(Date.now() / 1000) : null);
  const going = (at: number) => backups.length > keep && at >= keep - 1;

  const row = (backup: Backup, at: number) => {
    const when = formatWhen(backup.takenAt);
    const said = midSentence(when);
    const how = !backup.readable
      ? "unreadable"
      : going(at)
        ? "removed at the next backup"
        : howTaken(backup.how);
    const here = restoring?.name === backup.name;
    let under: ReactNode = null;
    if (here && restoring) {
      under = (
        <RowProgress sentence={`Restoring the index from ${said}…`} percent={restoring.percent} />
      );
    } else if (asking === backup.name) {
      under = (
        <RowQuestion
          answers={
            <>
              <Button kind="danger" glyph="undo" onClick={() => restore(backup)}>
                Restore Index
              </Button>
              <Button onClick={() => cancel(backup.name)}>Cancel</Button>
            </>
          }
        >
          Restore the index from <Term>{said}</Term>? Tags, labels, notes, statuses, covers,
          favourites, keys and the undo journal go back to then.
          <Forgotten forgets={forgets} /> The index as it is now is kept as a backup first.
          {stopping(
            progress?.copies.length ?? 0,
            progress?.moves.length ?? 0,
            progress?.exports.length ?? 0,
          )}
        </RowQuestion>
      );
    }
    return (
      <BackupRow
        key={backup.name}
        when={when}
        how={how}
        going={going(at)}
        size={formatBytes(backup.bytes)}
        asking={under}
        onKeyDown={rowKeys(backup.name)}
        action={
          backup.readable && (
            <Button
              small
              ref={(element) => {
                if (element) buttons.current.set(backup.name, element);
                else buttons.current.delete(backup.name);
              }}
              onClick={() => {
                if (busy) return;
                void restoreForgets(backup.name)
                  .catch(() => "unknown" as const)
                  .then((forgotten) => {
                    setForgets(forgotten);
                    setAsking(backup.name);
                  });
              }}
            >
              Restore…
            </Button>
          )
        }
      />
    );
  };

  // Then nothing in the section scrolls of its own, so all of it does.
  const none = backups.length === 0 && pending === null;

  return (
    <div ref={root} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
      <div
        className={`flex min-h-0 flex-1 flex-col gap-2.5 px-6 pt-1.5 pb-4 ${none ? "overflow-auto" : ""}`}
      >
        <Head count={count} onBackUp={backUp} />
        <Rows
          rows={[
            {
              label: "Backups to Keep",
              control: (
                <Dropdown
                  label="Backups to Keep"
                  align="end"
                  options={KEPT}
                  value={String(keep)}
                  onChange={(kept) => {
                    setShelved({ ...shelved, keep: Number(kept) });
                    void setBackupsKept(Number(kept))
                      .catch(failed(`Could not keep ${kept} backups.`))
                      .finally(load);
                  }}
                />
              ),
            },
          ]}
        />
        {none ? (
          <div className="min-h-fit flex-1 rounded-control bg-panel inset-ring inset-ring-line">
            <EmptyState glyph="backups" title="No Backups Yet" />
          </div>
        ) : (
          <BackupGroup label="Backups of the index">
            <PushDown open={pending !== null}>
              {pending !== null && (
                <BackupRow
                  when={formatWhen(pending)}
                  how="Backing up…"
                  size={<Bar percent={0} />}
                />
              )}
            </PushDown>
            {backups.map(row)}
          </BackupGroup>
        )}
      </div>
      {said?.kind === "line" && (
        <Line glyph="done" sentence={said.sentence} onDismiss={() => setSaid(null)} />
      )}
      {said?.kind === "band" && (
        <Band sentence={said.sentence} path={said.path} onDismiss={() => setSaid(null)} />
      )}
    </div>
  );
}

/** A restore, run outside the section so that leaving it and coming back loses nothing. */
async function restoreIndex(backup: Backup) {
  if (settingsHeld()) return;
  const when = midSentence(formatWhen(backup.takenAt));
  startRestore(backup.name);
  const heard = listen<number>("restore-progress", (event) =>
    restoreProgress(backup.name, event.payload),
  ).catch(unasked);
  let ended: RestoreEnd;
  try {
    const restored = await restoreBackup(backup.name);
    if (restored.kind === "unreadable") {
      ended = {
        kind: "band",
        sentence: `The backup from ${when} could not be read. The index is as it was.`,
        focus: backup.name,
      };
    } else {
      setNews(null);
      await libraryChanged();
      ended = {
        kind: "line",
        sentence: `Restored the index from ${when}.`,
        focus: restored.back.name,
      };
    }
  } catch (error) {
    ended = {
      kind: "band",
      sentence: `The index could not be restored. ${whyFailed(error)} The index is as it was.`,
      focus: backup.name,
    };
  } finally {
    void heard.then((unlisten) => unlisten?.());
  }
  finishRestore(ended);
}

/**
 * What a restore forgets of the Trash, said on its question: the sources added since that have
 * files there, and every file there it forgets, which stay in the Recycle Bin.
 */
function Forgotten({ forgets }: { forgets: Forgets | "unknown" | null }) {
  if (forgets === "unknown") {
    return <> Any source added since is forgotten; its files in the Recycle Bin stay there.</>;
  }
  const stays = binStays(forgets?.files ?? 0);
  if (!forgets || !stays) return null;
  const one = forgets.sources.length === 1;
  return (
    <>
      {" "}
      <Term>{listed(forgets.sources)}</Term> {one ? "was" : "were"} added since, so{" "}
      {one ? "it is" : "they are"} forgotten; {one ? "its" : "their"} <Term>{stays.files}</Term>{" "}
      {stays.verb} there, out of the app.
    </>
  );
}

/** What a restore stops first, said on its question while it runs. */
function stopping(copies: number, moves: number, exports: number) {
  const parts = [
    ...(copies > 0 ? [copies === 1 ? "the copy" : "the copies"] : []),
    ...(moves > 0 ? [moves === 1 ? "the move" : "the moves"] : []),
    ...(exports > 0 ? [exports === 1 ? "the export" : "the exports"] : []),
  ];
  const what =
    parts.length > 2 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts.join(" and ");
  if (!what) return "";
  const one = copies + moves + exports === 1;
  return ` ${what.charAt(0).toUpperCase()}${what.slice(1)} running now ${one ? "is" : "are"} stopped first, as Cancel would stop ${one ? "it" : "them"}.`;
}

/** How many it keeps and what they weigh, and Back Up Now. */
function Head({ count, onBackUp }: { count: Wording; onBackUp: () => void }) {
  return (
    <header className="flex shrink-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-fg-dim text-small tabular-nums">
        <Figures parts={count} />
      </span>
      <Button onClick={onBackUp}>Back Up Now</Button>
    </header>
  );
}

import { convertFileSrc } from "@tauri-apps/api/core";
import { type CSSProperties, type KeyboardEvent, useId, useRef, useState } from "react";

import type { CoverChoice } from "../../ipc/bindings/CoverChoice";
import { folderCoverChoices, setFolderCover } from "../../ipc/commands";
import { GlyphButton } from "../../ui/GlyphButton";
import { Plate } from "../../ui/Plate";
import { HEADING, OPTION, RULE, SURFACE } from "../../ui/surface";
import { failed } from "../failure";
import { detailChanged } from "./folder-detail";

type Props = {
  folderId: number;
  title: string;
  /** The picture chosen, or `null` while the first stands in. */
  chosen: number | null;
  /** The anchor name the cover carries, which the picker opens beside. */
  anchor: string;
};

const COLUMNS = 3;

/**
 * The pencil on a folder's cover, and the picker it opens beside it: every picture in the branch,
 * the first marked as the one standing in, the chosen one as the cover. DESIGN.md "Components".
 */
export function CoverPicker({ folderId, title, chosen, anchor }: Props) {
  const id = useId();
  const pencil = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<CoverChoice[]>([]);

  const targets = () => [
    ...(panel.current?.querySelectorAll<HTMLElement>("[data-choice], [data-clear]") ?? []),
  ];

  const pick = (itemId: number | null) => {
    panel.current?.hidePopover();
    pencil.current?.focus();
    if (itemId !== chosen) {
      void setFolderCover(folderId, itemId)
        .then(detailChanged)
        .catch(failed(`Could not change the cover of ${title}.`));
    }
  };

  // The pictures move in rows of three; down from the last row reaches Clear Cover.
  const onKeyDown = (event: KeyboardEvent) => {
    const list = targets();
    const at = list.indexOf(document.activeElement as HTMLElement);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: COLUMNS, ArrowUp: -COLUMNS }[event.key];
    if (step === undefined || at < 0) return;
    event.preventDefault();
    const pictures = choices.length;
    let next = at + step;
    if (at < pictures && next >= pictures) next = event.key === "ArrowDown" ? pictures : at;
    if (at === pictures) next = event.key === "ArrowUp" ? pictures - 1 : at;
    list[Math.min(Math.max(next, 0), list.length - 1)]?.focus();
  };

  return (
    <>
      <span className="absolute top-tile-inset right-tile-inset grid">
        <GlyphButton
          ref={pencil}
          small
          glyph="pencil"
          label={chosen === null ? "Choose Cover · First Picture Now" : "Change Cover"}
          description={
            chosen === null ? "Until one is chosen, the first picture is the cover." : undefined
          }
          popoverTarget={id}
          opens="listbox"
          expanded={open}
        />
      </span>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={`Choose Cover for ${title}`}
        onToggle={(event) => {
          const opened = event.newState === "open";
          setOpen(opened);
          if (!opened) return;
          void folderCoverChoices(folderId)
            .then((found) => {
              setChoices(found);
              // The picture it is now takes the keyboard, once the list has drawn.
              requestAnimationFrame(() => {
                const now = chosen ?? found[0]?.itemId;
                panel.current?.querySelector<HTMLElement>(`[data-choice="${now}"]`)?.focus();
              });
            })
            .catch(() => setChoices([]));
        }}
        onKeyDown={onKeyDown}
        style={
          {
            positionAnchor: anchor,
            top: "anchor(top)",
            left: "anchor(right)",
            positionTryFallbacks: "flip-inline, --slide, --slide flip-inline, --corner",
          } as CSSProperties
        }
        className={`mr-(--drop) mb-(--drop) ml-tile-gap max-h-[calc(100dvh-2*var(--drop))] w-menu origin-top-left ${SURFACE}`}
      >
        <p className={HEADING}>
          <span className="truncate">Cover for {title}</span>
        </p>
        <div
          role="listbox"
          aria-label={`Cover for ${title}`}
          className="grid min-h-0 max-h-[calc(3*var(--spacing-cover-choice)+5*var(--spacing))] grid-cols-3 gap-1.5 overflow-y-auto px-1.5 pt-0.5 pb-1.5"
        >
          {choices.map((choice, index) => {
            const mark = choice.itemId === chosen ? "Cover" : index === 0 ? "First" : null;
            return (
              <button
                key={choice.itemId}
                type="button"
                role="option"
                aria-selected={choice.itemId === chosen}
                aria-label={mark ? `Picture ${index + 1} · ${mark}` : `Picture ${index + 1}`}
                data-choice={choice.itemId}
                tabIndex={-1}
                onClick={() => pick(choice.itemId)}
                // A layer of its own, so its focus ring is drawn over the picture and not under it.
                className="group focus-ring-inset relative isolate h-cover-choice rounded-box [--ring-in:var(--outline)]"
              >
                <span className="block size-full overflow-hidden rounded-box border-(length:--outline) border-line bg-wash transition-colors duration-(--motion-quick) group-hover:border-line-strong motion-reduce:transition-none">
                  {choice.thumb && (
                    <img
                      src={convertFileSrc(choice.thumb)}
                      alt=""
                      loading="lazy"
                      draggable={false}
                      className="size-full object-cover"
                    />
                  )}
                </span>
                {mark && <Plate className="absolute bottom-1.5 left-1.5">{mark}</Plate>}
              </button>
            );
          })}
        </div>
        {chosen !== null && (
          <>
            <span className={RULE} />
            <button
              type="button"
              data-clear
              tabIndex={-1}
              onClick={() => pick(null)}
              className={OPTION}
            >
              <span className="flex-1 truncate">Clear Cover</span>
              <span className="text-fg-dim text-key">back to the first</span>
            </button>
          </>
        )}
      </div>
    </>
  );
}

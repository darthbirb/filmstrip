import { getCurrentWindow } from "@tauri-apps/api/window";
import type { ReactNode } from "react";

import mark from "../../assets/mark.svg";
import { CaptionButton } from "../../ui/CaptionButton";
import { useWindowState } from "./useWindowState";

type Props = {
  search?: ReactNode;
  /** Opens Settings, from the gear beside the caption buttons. */
  onSettings?: () => void;
  settingsOpen?: boolean;
  /** Full screen has no bar: the window has no edges to hold and nothing is beside the picture. */
  hidden?: boolean;
};

/** The caption strip, with search centred on the window. DECISIONS.md "The window". */
export function WindowBar({ search, onSettings, settingsOpen = false, hidden = false }: Props) {
  const { maximized, focused } = useWindowState();
  const win = getCurrentWindow();
  const dimmed = !focused;

  return (
    <header
      data-tauri-drag-region
      hidden={hidden}
      className="@container grid h-caption shrink-0 grid-cols-[minmax(max-content,1fr)_minmax(auto,var(--spacing-bar-search))_minmax(max-content,1fr)] items-center border-line border-b-(length:--outline) bg-panel"
    >
      {/* Ignores the pointer, so the bar beneath it still drags. */}
      <span
        className={`pointer-events-none flex items-center gap-2.25 justify-self-start pr-2 pl-3.5 text-wordmark ${dimmed ? "text-fg-dim" : "text-fg"}`}
      >
        <img src={mark} alt="" className="size-mark shrink-0" />
        <span className="@max-bar-name:hidden">Filmstrip</span>
      </span>
      <div className="flex h-control min-w-bar-search-min">{search}</div>
      <div className="flex h-full justify-self-end pl-1">
        {onSettings && (
          <CaptionButton
            glyph="settings"
            label="Settings"
            dimmed={dimmed}
            expanded={settingsOpen}
            onClick={onSettings}
          />
        )}
        <CaptionButton
          glyph="minimize"
          label="Minimise"
          dimmed={dimmed}
          onClick={() => void win.minimize()}
        />
        <CaptionButton
          glyph={maximized ? "restore" : "maximize"}
          label={maximized ? "Restore Down" : "Maximise"}
          dimmed={dimmed}
          onClick={() => void win.toggleMaximize()}
        />
        <CaptionButton
          glyph="close"
          label="Close"
          dimmed={dimmed}
          onClick={() => void win.close()}
        />
      </div>
    </header>
  );
}

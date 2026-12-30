import { useEffect, useState } from "react";

import { GlyphButton } from "../ui/GlyphButton";
import { ExportSheetHost } from "./export/ExportSheet";
import { Frame } from "./frame/Frame";
import { Dragging, PaneDropRing } from "./grid/drag";
import { FolderBand } from "./grid/FolderBand";
import { Grid } from "./grid/Grid";
import { GridHeader } from "./grid/GridHeader";
import { DEFAULT_LAYOUT } from "./grid/layout";
import { Notices } from "./grid/Notices";
import { SelectionBar } from "./grid/SelectionBar";
import { useDestinationKeys, useFileKeys } from "./keys";
import { addFolder } from "./navigation/add-source";
import { DeleteQuestion } from "./navigation/delete-folder";
import { Foot } from "./navigation/Foot";
import { Navigation } from "./navigation/Navigation";
import { Rail } from "./navigation/Rail";
import { FullMessages } from "./pane/FullMessages";
import { useEscapeLeavesFullScreen, useFullScreen } from "./pane/full-screen";
import { useWindowLeaves } from "./pane/full-window";
import { MovePickerHost } from "./pane/move-picker";
import { NoBinQuestion } from "./pane/no-bin";
import { Pane, PaneHeader } from "./pane/Pane";
import { PaneDetailProvider } from "./pane/pane-detail";
import { setPaneOpen, whenShownInPane } from "./pane/pane-store";
import { ExplorerGhost, PickHost, useExplorerDrops } from "./paste/drop";
import { usePasteKey } from "./paste/keys";
import { usePreferences, useScaleHotkeys } from "./preferences";
import { useSearchKeys } from "./search/keys";
import { SearchField } from "./search/SearchField";
import { useLaunchBackup } from "./settings/backup-words";
import { Settings } from "./settings/Settings";
import { closeSettings, openSettings, useSettingsRequest } from "./settings/settings-store";
import { ReportBanner } from "./undo/ReportBanner";
import { useUndoKey } from "./undo/undo";
import { WindowBar } from "./window-bar/WindowBar";

export function App() {
  useScaleHotkeys();
  const layout = usePreferences().layout ?? DEFAULT_LAYOUT;
  const settings = useSettingsRequest();
  const full = useFullScreen();
  useEscapeLeavesFullScreen();
  useWindowLeaves();
  useUndoKey();
  useDestinationKeys();
  useFileKeys();
  useSearchKeys();
  usePasteKey();
  useExplorerDrops();
  useLaunchBackup();

  return (
    <div className="flex h-dvh flex-col bg-ground text-fg">
      <WindowBar
        search={<SearchField />}
        onSettings={() => openSettings()}
        settingsOpen={settings !== null}
        hidden={full}
      />
      <PaneDetailProvider>
        <Frame
          nav={<Navigation />}
          navControl={
            <GlyphButton
              glyph="plus"
              label="Add Source…"
              kind="add"
              onClick={() => void addFolder("library")}
            />
          }
          navFoot={<Foot />}
          navRail={<Rail />}
          navRailFoot={<Foot rail />}
          location={<GridHeader />}
          band={<FolderBand />}
          notices={
            <>
              <DeleteQuestion />
              <NoBinQuestion />
              {!full && <ReportBanner />}
              <Notices />
            </>
          }
          grid={<Grid mode={layout} />}
          gridFoot={<SelectionBar />}
          pane={<Pane />}
          paneHeader={<PaneHeader />}
          paneOverlay={
            <>
              <PaneDropRing />
              <FullMessages />
            </>
          }
          revealPane={whenShownInPane}
          onPaneOpen={setPaneOpen}
          full={full}
        />
      </PaneDetailProvider>
      <MovePickerHost />
      <Dragging />
      <ExplorerGhost />
      <PickHost />
      <ExportSheetHost />
      <Settings
        open={settings !== null}
        onClose={closeSettings}
        section={settings?.section}
        asking={settings?.asking}
      />
      {import.meta.env.DEV && (
        <footer
          hidden={full}
          className="flex items-center gap-4 border-line border-t px-3 py-1 text-fg-dim text-small"
        >
          <DisplayReadout />
        </footer>
      )}
    </div>
  );
}

// What the display settings actually reach: zoom, Windows text size, display scaling.
function DisplayReadout() {
  const [reading, setReading] = useState(read);

  useEffect(() => {
    const update = () => setReading(read());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return (
    <output data-testid="display-readout" className="tabular-nums">
      {reading}
    </output>
  );
}

function read() {
  const rootFont = getComputedStyle(document.documentElement).fontSize;
  return `dpr ${window.devicePixelRatio} · root ${rootFont} · viewport ${window.innerWidth}×${window.innerHeight}`;
}

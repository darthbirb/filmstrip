import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

import { sayFailed, unasked } from "../failure";
import { getFullScreen, setFullScreen } from "./full-screen";

// Windows' own full screen, kept the same as the app's. DECISIONS.md "Full screen".
let wanted = false;
let filled = false;
let settling = false;

/** Asks the window to fill the screen, or to go back to how it was. */
export function fillWindow(next: boolean) {
  wanted = next;
  if (!settling) void settle();
}

/** One call at a time, so quick presses end with the window as the last of them left the app. */
async function settle() {
  settling = true;
  while (filled !== wanted) {
    const next = wanted;
    try {
      await getCurrentWindow().setFullscreen(next);
      filled = next;
    } catch (error) {
      filled = (await isFilled()) ?? !next;
      if (wanted !== next) continue;
      wanted = filled;
      if (filled === next) continue;
      setFullScreen(filled);
      sayFailed(next ? "Could not fill the screen." : "Could not leave full screen.", error);
    }
  }
  settling = false;
}

/** What the window says of itself, or nothing when it does not answer. */
async function isFilled() {
  const answer: unknown = await getCurrentWindow().isFullscreen().catch(unasked);
  return typeof answer === "boolean" ? answer : null;
}

/** A window that left full screen another way takes the app with it; one full on its own is put back. */
export function useWindowLeaves() {
  useEffect(() => {
    const look = async () => {
      if (settling) return;
      const now = await isFilled();
      if (settling || now === null || now === wanted) return;
      filled = now;
      if (getFullScreen()) setFullScreen(false);
      else void settle();
    };
    void look();
    const unlisten = getCurrentWindow().onResized(() => void look());
    return () => void unlisten.then((stop) => stop());
  }, []);
}

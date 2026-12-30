import { emit, TauriEvent } from "@tauri-apps/api/event";

import type { Handlers } from "./library";

// The window's own full screen, as the app asks for it and reads it back. The browser's window
// stays as it is, so only the app's half is seen. DEVELOPMENT.md "Seeing the app".
let full = false;

export const commands: Handlers = {
  "plugin:window|set_fullscreen": ({ value }) => {
    full = value === true;
  },
  "plugin:window|is_fullscreen": () => full,
};

/** Whether the app has had the window fill the screen. */
export const windowFilled = () => full;

/** Has Windows put the window in or out of full screen behind the app's back. */
export async function fillOutside(next: boolean) {
  full = next;
  await emit(TauriEvent.WINDOW_RESIZED, { width: window.innerWidth, height: window.innerHeight });
}

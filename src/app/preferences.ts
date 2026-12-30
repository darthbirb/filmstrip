import { useEffect, useSyncExternalStore } from "react";

import type { Naming } from "../ipc/bindings/Naming";
import type { Sort } from "../ipc/bindings/Sort";
import type { Theme } from "../ipc/bindings/Theme";
import { setInterfaceSize, setUiPreferences, uiPreferences } from "../ipc/commands";
import { isSortKey } from "../ipc/sort";
import { failed, unasked } from "./failure";
import type { LayoutMode } from "./grid/layout";
import { DEFAULT_THEME, THEMES, wearTheme } from "./theme";

// The interface's own preferences, kept in filmstrip.config.json. DECISIONS.md "The interface size".
export type Preferences = {
  scale: number;
  /** Dark until another is chosen. The launch reads it too, by this name, before the page does. */
  theme?: Theme;
  widths?: { nav: number; pane: number };
  hidden?: { nav: boolean; pane: boolean };
  /** The grid's tile size, in rem. */
  tile?: number;
  /** The grid's layout: rows that keep each picture's shape, or squares. */
  layout?: LayoutMode;
  /** Whether the pane's details are open, for every item it shows. */
  details?: boolean;
  /** The folders files were last moved to, newest first: the move picker's Recent. */
  recent?: number[];
  /** The sorting source a deleted folder's files move to without asking; absent, it asks. */
  deleteInto?: number;
  /** The order last chosen in each kind of place that has one. */
  sort?: Partial<Record<SortPlace, Sort>>;
  /** The folder the last zip went into, where the save dialog opens next. */
  exportDir?: string;
  /** How the last export named its files. */
  exportNaming?: Naming;
  /** A video's volume, from 0 to 1, kept while muted for the unmute to return to. */
  volume?: number;
  /** Whether videos play muted. */
  muted?: boolean;
};

/** The kinds of place that keep an order of their own; the Trash runs by its days. */
export const SORT_PLACES = ["folder", "sorting", "search"] as const;
export type SortPlace = (typeof SORT_PLACES)[number];

/** How many folders the move picker's Recent keeps. */
export const RECENT = 3;

/** The interface sizes Settings offers and Ctrl+= and Ctrl+- step through; 1 is Windows' root size. */
export const SCALES = [0.8, 1, 1.25, 1.5, 2];
const DEFAULTS: Preferences = { scale: 1 };
// A write waits this long after the last change, so dragging a splitter saves once.
const SAVE_DELAY_MS = 400;

let current: Preferences = DEFAULTS;
let pendingSave: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

/** Reads what was saved; anything missing or malformed falls back to the defaults. */
export async function loadPreferences() {
  const stored = await uiPreferences().catch(unasked);
  current = { ...DEFAULTS, ...validated(stored) };
  applyScale();
  wearTheme(current.theme ?? DEFAULT_THEME);
  notify();
}

export function getPreferences() {
  return current;
}

export function updatePreferences(change: Partial<Preferences>) {
  const { theme, scale } = current;
  current = { ...current, ...change };
  applyScale();
  if (current.theme !== theme) wearTheme(current.theme ?? DEFAULT_THEME);
  // The window's least follows it. DECISIONS.md "The smallest window".
  if (current.scale !== scale) void setInterfaceSize(current.scale).catch(unasked);
  notify();
  clearTimeout(pendingSave);
  pendingSave = setTimeout(() => {
    void setUiPreferences(current).catch(failed("The settings were not saved."));
  }, SAVE_DELAY_MS);
}

export function usePreferences() {
  return useSyncExternalStore(subscribe, getPreferences);
}

/** Ctrl+= and Ctrl+- step the interface size; Ctrl+0 puts it back. */
export function useScaleHotkeys() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return;
      const at = SCALES.indexOf(current.scale);
      let next: number | undefined;
      if (event.key === "=" || event.key === "+")
        next = SCALES[Math.min(at + 1, SCALES.length - 1)];
      else if (event.key === "-") next = SCALES[Math.max(at - 1, 0)];
      else if (event.key === "0") next = DEFAULTS.scale;
      if (next === undefined) return;
      event.preventDefault();
      if (next !== current.scale) updatePreferences({ scale: next });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function applyScale() {
  document.documentElement.style.fontSize =
    current.scale === DEFAULTS.scale ? "" : `${current.scale * 100}%`;
}

function validated(value: unknown): Partial<Preferences> {
  if (typeof value !== "object" || value === null) return {};
  const {
    scale,
    theme,
    widths,
    hidden,
    tile,
    layout,
    details,
    recent,
    deleteInto,
    sort,
    exportDir,
    exportNaming,
    volume,
    muted,
  } = value as Record<string, unknown>;
  const valid: Partial<Preferences> = {};
  if (typeof scale === "number" && Number.isFinite(scale)) valid.scale = nearestScale(scale);
  const savedTheme = THEMES.find((one) => one === theme);
  if (savedTheme) valid.theme = savedTheme;
  const savedWidths = pair<number>(widths, "number");
  if (savedWidths) valid.widths = savedWidths;
  const savedHidden = pair<boolean>(hidden, "boolean");
  if (savedHidden) valid.hidden = savedHidden;
  if (typeof tile === "number" && Number.isFinite(tile) && tile > 0) valid.tile = tile;
  if (layout === "justified" || layout === "uniform") valid.layout = layout;
  if (typeof details === "boolean") valid.details = details;
  if (Array.isArray(recent)) valid.recent = recent.filter(Number.isInteger).slice(0, RECENT);
  if (typeof deleteInto === "number" && Number.isInteger(deleteInto)) valid.deleteInto = deleteInto;
  const sorts = sortsOf(sort);
  if (sorts) valid.sort = sorts;
  if (typeof exportDir === "string" && exportDir !== "") valid.exportDir = exportDir;
  if (exportNaming === "keep" || exportNaming === "folders") valid.exportNaming = exportNaming;
  if (typeof volume === "number" && volume >= 0 && volume <= 1) valid.volume = volume;
  if (typeof muted === "boolean") valid.muted = muted;
  return valid;
}

/** Each kind of place's saved order that reads as one; a malformed one falls back to the first. */
function sortsOf(value: unknown) {
  if (typeof value !== "object" || value === null) return undefined;
  const sorts: Partial<Record<SortPlace, Sort>> = {};
  for (const place of SORT_PLACES) {
    const { key, dir, seed } = ((value as Record<string, unknown>)[place] ?? {}) as Record<
      string,
      unknown
    >;
    if (!isSortKey(key) || (dir !== "asc" && dir !== "desc")) continue;
    if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed >= 2 ** 32)
      continue;
    sorts[place] = { key, dir, seed };
  }
  return sorts;
}

/** The step a saved size is nearest, so a size saved under older steps still lands on one. */
function nearestScale(scale: number) {
  return SCALES.reduce((best, step) =>
    Math.abs(step - scale) < Math.abs(best - scale) ? step : best,
  );
}

function pair<T>(value: unknown, type: "number" | "boolean") {
  if (typeof value !== "object" || value === null) return undefined;
  const { nav, pane } = value as Record<string, unknown>;
  return typeof nav === type && typeof pane === type
    ? ({ nav, pane } as { nav: T; pane: T })
    : undefined;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify() {
  for (const listener of listeners) listener();
}

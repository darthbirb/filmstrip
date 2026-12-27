import type { HeadedMenu, MenuAnchor } from "../../ui/Menu";
import type { Held } from "../navigation/place-facts";
import type { Place } from "../place";

/** A point in the window, where the ground's menu opened and what its verbs open against. */
export type Point = { x: number; y: number };

/** What a place menu's follow-ups open against: a menu, a picker, and the export sheet hung under it. */
export type Against = {
  anchor: () => MenuAnchor;
  sheet: () => HTMLElement | null;
  /** Whose keys its rows end in: the ground's Ctrl+V, or F2 on a row that has the focus. */
  keys?: "ground" | "row";
};

/**
 * Navigation's menu for a place, the one its row has, opened somewhere other than its row: the
 * grid's ground, a search's folder card, the pane's ⋯. DECISIONS.md "Right-click menus".
 */
export type PlaceMenu = (place: Place, against: Against, held?: Held) => HeadedMenu;

/** A menu has handed the focus back to what opened it by the time a verb runs. */
export const fromFocus: Against = {
  anchor: () => {
    const element = document.activeElement;
    return element instanceof HTMLElement ? { element } : { x: 0, y: 0 };
  },
  sheet: () => {
    const element = document.activeElement;
    return element instanceof HTMLElement ? element : null;
  },
};

let menu: PlaceMenu = () => ({ groups: [] });

/** Navigation says what each place's menu holds; the newest answer stands. */
export function setPlaceMenu(next: PlaceMenu) {
  menu = next;
}

/**
 * A place's menu, its verbs opening `against` where it was asked from; `held` is what is known
 * there of a folder navigation may never have listed.
 */
export function placeMenu(place: Place, against: Against, held?: Held) {
  return menu(place, against, held);
}

/** The menu a right-click on the grid's ground opens: the place's own. */
export function groundMenu(place: Place, at: Point) {
  return menu(place, { anchor: () => at, sheet: placeHeader, keys: "ground" });
}

/** The header naming the place, which a sheet asked for from the ground hangs under. */
export function placeHeader() {
  return document.querySelector<HTMLElement>("[data-place-header]:not([inert] *)");
}

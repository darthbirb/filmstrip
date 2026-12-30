import type { Reason } from "../ipc/bindings/Reason";

// What `sanitize::refuse_folder_title` answers, asked as a name is typed.

const FORBIDDEN = /[<>:"/\\|?*\p{Cc}]/u;
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const LONGEST = 255;

/** A folder's name as Windows keeps it: no space before it, and no full stop or space after it. */
export const tidied = (typed: string) => typed.trimStart().replace(/[. ]+$/, "");

/** Why Windows would not take what is typed as a folder's name, or null for a name it takes. */
export function refusedTitle(typed: string): Reason | null {
  const character = [...typed].find((one) => FORBIDDEN.test(one));
  if (character !== undefined) return { kind: "forbiddenCharacter", character };
  const name = tidied(typed);
  const [stem = ""] = name.split(".");
  if (RESERVED.test(stem.trimEnd())) return { kind: "reservedName", name };
  return name.length > LONGEST ? { kind: "nameTooLong" } : null;
}

type Titled = { title: string };

const inOrder = new Intl.Collator(undefined, { sensitivity: "base" });

/** Folders as every tree lists them: an accent beside its letter, where SQLite puts it after z. */
export const byTitle = (a: Titled, b: Titled) => inOrder.compare(a.title, b.title);

/** Whether a folder of that name is among these, as Windows tells names apart. */
export const holdsTitle = (siblings: readonly Titled[], name: string) =>
  siblings.some((one) => one.title.toLowerCase() === name.toLowerCase());

/** The name a new folder starts with: the first of Windows' own that is free there. */
export function freshTitle(siblings: readonly Titled[]) {
  for (let n = 1; ; n++) {
    const title = n === 1 ? "New folder" : `New folder (${n})`;
    if (!holdsTitle(siblings, title)) return title;
  }
}

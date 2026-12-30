import {
  Fragment,
  type MouseEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import type { Theme } from "../../ipc/bindings/Theme";
import { Band } from "../../ui/Band";
import { Dropdown } from "../../ui/Dropdown";
import { EmptyRoom, NothingMatches } from "../../ui/EmptyState";
import { FilterField } from "../../ui/FilterField";
import { Glyph } from "../../ui/Glyph";
import { GlyphButton } from "../../ui/GlyphButton";
import type { GlyphName } from "../../ui/glyphs";
import { Segmented } from "../../ui/Segmented";
import { wholeWhenCut } from "../../ui/tooltip";
import { whenFaded } from "../../ui/when-faded";
import { DEFAULT_LAYOUT, type LayoutMode } from "../grid/layout";
import { whileFree } from "../key-free";
import { setNews, useNews } from "../navigation/foot-slot";
import { SCALES, updatePreferences, usePreferences } from "../preferences";
import { DEFAULT_THEME, THEMES } from "../theme";
import { Backups } from "./Backups";
import { Keys } from "./Keys";
import { Caption, ROOM, type Row, Rows, Said } from "./Rows";
import { Sources } from "./Sources";
import { settingsHeld, useSettingsHeld } from "./settings-store";
import { Trash } from "./Trash";
import { Tags } from "./tags/Tags";

type Section = {
  id: string;
  /** The heading it sits under in the rail. */
  group: string;
  title: string;
  glyph: GlyphName;
  /** What the rows are about, over them. */
  caption?: string;
  rows: Row[];
  /** A section whose shape is its own, rather than a list of labels and controls. */
  body?: ReactNode;
  /** A body that fills the section and scrolls inside itself, so the dialog never grows. */
  fill?: boolean;
};

const THEME_NAMES: Record<Theme, string> = {
  system: "System",
  dark: "Dark",
  light: "Light",
  black: "Black",
};
const THEME_CHOICES = THEMES.map((theme) => ({ value: theme, label: THEME_NAMES[theme] }));

const SIZES = SCALES.map((scale) => ({ value: String(scale), label: `${scale * 100}%` }));

const LAYOUTS: readonly { value: LayoutMode; label: string; glyph: GlyphName }[] = [
  { value: "justified", label: "Rows", glyph: "rows" },
  { value: "uniform", label: "Squares", glyph: "squares" },
];

/** Every preference with nowhere on screen to set it. DECISIONS.md "Settings". */
function useSections(asking?: number): Section[] {
  const { scale, theme = DEFAULT_THEME, layout = DEFAULT_LAYOUT } = usePreferences();
  return [
    {
      id: "appearance",
      group: "App",
      title: "Appearance",
      glyph: "appearance",
      caption: "Interface",
      rows: [
        {
          label: "Theme",
          control: (
            <Segmented
              label="Theme"
              stacks
              options={THEME_CHOICES}
              value={theme}
              onChange={(next) => updatePreferences({ theme: next })}
            />
          ),
        },
        {
          label: "Interface Size",
          control: (
            <Dropdown
              label="Interface Size"
              align="end"
              options={SIZES}
              value={String(scale)}
              onChange={(size) => updatePreferences({ scale: Number(size) })}
            />
          ),
        },
        {
          label: "Grid Layout",
          control: (
            <Dropdown
              label="Grid Layout"
              align="end"
              options={LAYOUTS}
              value={layout}
              onChange={(mode) => updatePreferences({ layout: mode })}
            />
          ),
        },
      ],
    },
    {
      id: "sources",
      group: "Library",
      title: "Sources",
      glyph: "source",
      rows: [],
      body: <Sources asking={asking} />,
    },
    {
      id: "keys",
      group: "Library",
      title: "Destination Keys",
      glyph: "keyboard",
      rows: [],
      body: <Keys />,
    },
    {
      id: "tags",
      group: "Library",
      title: "Tags",
      glyph: "tag",
      rows: [],
      body: <Tags />,
      fill: true,
    },
    {
      id: "backups",
      group: "Library",
      title: "Backups",
      glyph: "backups",
      rows: [],
      body: <Backups />,
      fill: true,
    },
    {
      id: "trash",
      group: "Library",
      title: "Trash",
      glyph: "trash",
      rows: [],
      body: <Trash />,
    },
  ];
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** The section it opens on, when it is opened to do something there. */
  section?: string;
  /** A source whose row opens already asking whether to remove it. */
  asking?: number;
};

type Drawn = Pick<Props, "section" | "asking"> & { opened: number; closing: boolean };

/** Whether a click was outside the box of what heard it, as one on a dialog's backdrop is. */
function beyond({ clientX: x, clientY: y, currentTarget }: MouseEvent<HTMLElement>) {
  const { left, top, right, bottom } = currentTarget.getBoundingClientRect();
  return x < left || x >= right || y < top || y >= bottom;
}

/** A dialog over the window. Every control writes as it is touched, so nothing needs saving. */
export function Settings({ open, onClose, section, asking }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Kept as it was once closed, until it has faded out, and drawn afresh when it opens again.
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  if (open && (!drawn || drawn.closing || drawn.section !== section || drawn.asking !== asking)) {
    const opened = (drawn?.opened ?? 0) + (drawn?.closing === false ? 0 : 1);
    setDrawn({ section, asking, opened, closing: false });
  } else if (!open && drawn && !drawn.closing) {
    setDrawn({ ...drawn, closing: true });
  }

  // Before any effect inside it runs, so a row that takes the focus on opening keeps it.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (open) return;
    if (element.open) element.close();
    whenFaded(element, () => setDrawn(null));
  }, [open]);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a modal dialog; the click is for the backdrop.
    <dialog
      ref={dialog}
      aria-labelledby="settings-title"
      onClose={onClose}
      onCancel={(event) => {
        if (settingsHeld()) event.preventDefault();
      }}
      // A click on the backdrop lands on the dialog itself, and so does one on its outline.
      onClick={(event) => {
        if (event.target === event.currentTarget && beyond(event) && !settingsHeld()) onClose();
      }}
      className="overlay m-auto h-dialog-height max-h-[calc(100dvh-var(--spacing-dialog-clear))] w-dialog overflow-clip p-0 backdrop:bg-scrim"
    >
      {drawn && (
        <Body key={drawn.opened} onClose={onClose} section={drawn.section} asking={drawn.asking} />
      )}
    </dialog>
  );
}

/** What an act asked from Settings could not do, at the foot of the panel it was asked from. */
function Failed() {
  const news = useNews();
  if (news?.kind !== "failed") return null;
  return (
    <Said>
      <Band sentence={news.line} onDismiss={() => setNews(null)} />
    </Said>
  );
}

function Body({ onClose, section, asking }: Omit<Props, "open">) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(section ?? null);
  const held = useSettingsHeld();
  const term = query.trim().toLowerCase();
  const [asked, setAsked] = useState(asking);
  const found = useSections(asked)
    .map((section) => ({
      ...section,
      rows: section.rows.filter((row) => row.label.toLowerCase().includes(term)),
    }))
    .filter((section) =>
      section.body ? section.title.toLowerCase().includes(term) : section.rows.length > 0,
    );
  const shown = found.find((section) => section.id === chosen) ?? found[0];
  // Asked once: the section left and come back to is drawn again, and would ask again.
  if (asked !== undefined && shown?.id !== section) setAsked(undefined);
  const groups = [...new Set(found.map((section) => section.group))];

  return (
    <div className="relative flex h-full">
      <div className="absolute top-3.5 right-3.5">
        <GlyphButton
          glyph="close"
          label="Close Settings"
          shortcut={whileFree(() => (settingsHeld() ? null : "Esc"))}
          onClick={() => {
            if (!settingsHeld()) onClose();
          }}
        />
      </div>
      {/* No more than half the dialog, so large text leaves the section its room. */}
      <nav
        aria-label="Sections"
        className="flex w-dialog-rail max-w-1/2 shrink-0 flex-col gap-0.75 overflow-auto border-line border-r-(length:--outline) bg-panel px-2.5 py-3"
      >
        <h2 id="settings-title" className="m-0 shrink-0 truncate px-2.25 pt-1.5 pb-2.5 text-dialog">
          Settings
        </h2>
        <div className="mb-1 shrink-0">
          <FilterField label="Find a setting" value={query} disabled={held} onChange={setQuery} />
        </div>
        {groups.map((group) => (
          <Fragment key={group}>
            <p className="m-0 px-2.25 pt-2 pb-0.5 text-eyebrow text-fg-dim">{group}</p>
            {found
              .filter((section) => section.group === group)
              .map((section) => {
                const current = section.id === shown?.id;
                return (
                  <button
                    key={section.id}
                    type="button"
                    aria-current={current || undefined}
                    disabled={held}
                    onClick={() => setChosen(section.id)}
                    className={`focus-ring-inset flex h-row shrink-0 items-center gap-2.25 rounded-control px-2.25 text-left text-row transition-colors duration-(--motion-quick) motion-reduce:transition-none ${current ? "ground-chosen font-extrabold text-fg" : "text-fg enabled:hover:bg-wash disabled:text-fg-dim"}`}
                  >
                    <Glyph
                      name={section.glyph}
                      filled
                      className={`text-icon ${current ? "" : "text-fg-dim"}`}
                    />
                    <span className="min-w-0 flex-1 truncate" {...wholeWhenCut(section.title)}>
                      {section.title}
                    </span>
                  </button>
                );
              })}
          </Fragment>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
        {shown ? (
          <section
            // Each starts at its own top, not where the one before it was scrolled to.
            key={shown.id}
            aria-label={shown.title}
            className="flex min-h-0 flex-1 flex-col [container-type:size]"
          >
            {/* Clear of the close button, which stands over this corner. */}
            <h3
              className="m-0 shrink-0 narrow:pl-2.5 truncate pt-4.5 pr-16 pb-1 pl-6 text-dialog"
              {...wholeWhenCut(shown.title)}
            >
              {shown.title}
            </h3>
            {shown.fill ? (
              shown.body
            ) : (
              <div className={ROOM}>
                {shown.caption && <Caption>{shown.caption}</Caption>}
                {shown.body ?? <Rows rows={shown.rows} />}
              </div>
            )}
          </section>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col pt-14">
            <EmptyRoom>
              <NothingMatches term={query.trim()} />
            </EmptyRoom>
          </div>
        )}
        <Failed />
      </div>
    </div>
  );
}

import { Band } from "../../ui/Band";
import { Button } from "../../ui/Button";
import { Line } from "../../ui/Line";
import type { FootNews } from "../navigation/foot-slot";
import { redo, undo } from "./undo";

const KINDS = ["done", "undone", "undoFailed", "redoFailed"] as const;

type UndoNewsKind = Extract<FootNews, { kind: (typeof KINDS)[number] }>;

/** News of an act or an undo that has a way back or forward. */
export function isUndoNews(news: FootNews | null): news is UndoNewsKind {
  return news !== null && (KINDS as readonly string[]).includes(news.kind);
}

/** What an act or an undo did, or could not, with the way back or forward. DECISIONS.md "Undo". */
export function UndoNews({ news, onDismiss }: { news: UndoNewsKind; onDismiss: () => void }) {
  const action =
    news.kind === "done" || news.kind === "undoFailed" ? (
      <Button glyph="undo" title="Undo · Ctrl+Z" onClick={() => void undo(news.batchId)}>
        Undo
      </Button>
    ) : (
      <Button glyph="redo" title="Redo · Ctrl+Y" onClick={() => void redo(news.batchId)}>
        Redo
      </Button>
    );
  if (news.kind === "done" || news.kind === "undone") {
    return (
      <Line
        glyph={news.kind === "done" ? "done" : "undo"}
        sentence={news.line}
        action={action}
        onDismiss={onDismiss}
      />
    );
  }
  return <Band sentence={news.line} action={action} onDismiss={onDismiss} />;
}

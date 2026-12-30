import { useLayoutEffect } from "react";

import { NOTICE_PLACE } from "../../ui/Notice";
import { News } from "../navigation/Foot";
import { type FootNews, useNews } from "../navigation/foot-slot";
import { ReportBanner } from "../undo/ReportBanner";
import { useReport } from "../undo/report-store";
import { useBars, useWithBars } from "./bars";
import { FADES } from "./over";
import { regainFocus } from "./picture-focus";

/** News of an act that was done, or had nothing to do: the rest failed or was refused, and waits. */
const PASSING: readonly FootNews["kind"][] = [
  "done",
  "exported",
  "said",
  "undone",
  "nothing",
  "noFiles",
];

/**
 * What an act came to, over the picture in full screen, which hides the foot of navigation and the
 * messages over the grid that would say it. What failed stays until it is put away, whatever the bars do; what was
 * done goes after a while, and comes back with them. DECISIONS.md "Full screen".
 */
export function FullMessages() {
  const news = useNews();
  const report = useReport();
  const full = useBars() !== "docked";
  const seen = useWithBars(news, "--linger-message");
  const passing = news !== null && PASSING.includes(news.kind);

  // biome-ignore lint/correctness/useExhaustiveDependencies: what goes may have held the focus.
  useLayoutEffect(() => {
    if (full) regainFocus();
  }, [full, news, report]);

  if (!full || (!news && !report)) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 bottom-[calc(var(--bars-foot,0px)+var(--spacing-over-foot))] z-2 flex flex-col items-end">
      {/* Clear of the bar and of the details open under it, while there is room for that. */}
      <div
        aria-hidden
        className="h-[calc(var(--bars-details,0px)+var(--spacing-header))] min-h-header shrink"
      />
      <div
        data-messages
        className="pointer-events-auto max-h-[max(100%-var(--spacing-header),50dvh)] w-full max-w-message-full shrink-0 overflow-y-auto overflow-x-hidden pb-1"
      >
        {report && <ReportBanner />}
        {news && (
          <div
            data-bars={passing ? "message" : undefined}
            inert={passing && !seen}
            className={`${NOTICE_PLACE} ${FADES} ${passing && !seen ? "opacity-0" : ""}`}
          >
            <div className="overflow-clip rounded-overlay border-(length:--outline) border-line bg-panel *:border-t-0">
              <News news={news} rail={false} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

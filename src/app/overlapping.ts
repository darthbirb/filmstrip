/** One read of several that may be under way at once, asked as it ends. */
export type Read = {
  /** Whether its answer may show, and if so counts it as shown. */
  shows: () => boolean;
  /** Whether one that began later has been shown, so its failure has nothing to say. */
  overtaken: () => boolean;
  /** Whether its failure may show in an answer's place: none has shown since, or still may from before. */
  standsAlone: () => boolean;
};

/**
 * Begins the reads of one thing, each to be asked as it ends whether it still counts.
 * DECISIONS.md "Reads that overlap".
 */
export function overlapping(): () => Read {
  let begun = 0;
  let shown = 0;
  const underWay = new Set<number>();
  return () => {
    const mine = ++begun;
    const before = shown;
    underWay.add(mine);
    const end = () => underWay.delete(mine);
    return {
      shows: () => {
        end();
        if (mine < shown) return false;
        shown = mine;
        return true;
      },
      overtaken: () => {
        end();
        return mine < shown;
      },
      standsAlone: () => {
        end();
        return shown === before && [...underWay].every((other) => other > mine);
      },
    };
  };
}

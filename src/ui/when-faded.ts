/**
 * Runs `done` once what has just closed has faded out, so it can stay drawn until then, or as soon as
 * it is taken off the page. Never, if it was opened again first.
 */
export function whenFaded(element: Element | null, done: () => void) {
  if (!element) return done();
  // Its own and its backdrop's, and nothing inside it, which may never end.
  const leaving = element
    .getAnimations({ subtree: true })
    .filter(({ effect }) => effect instanceof KeyframeEffect && effect.target === element)
    .map((animation) => animation.finished);
  void Promise.allSettled(leaving).then(() => {
    if (!element.matches(":popover-open, [open]")) done();
  });
}

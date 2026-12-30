/** Whether what had the keyboard has gone and left it on the page, so it has to be given a place. */
export const focusFell = () =>
  document.activeElement === null || document.activeElement === document.body;

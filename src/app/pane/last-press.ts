let pointer = false;

window.addEventListener(
  "pointerdown",
  () => {
    pointer = true;
  },
  true,
);
window.addEventListener(
  "keydown",
  () => {
    pointer = false;
  },
  true,
);

/** Whether the last thing pressed was the pointer, and not a key. */
export function pressedByPointer() {
  return pointer;
}

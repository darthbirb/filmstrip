/** How far along work is. Grey, because progress states a fact rather than raising an alarm. */
export function Bar({ percent }: { percent: number }) {
  return (
    <span className="block h-progress overflow-hidden rounded-full border-(length:--outline) border-line bg-ground">
      <span
        className="block h-full bg-fg-mid transition-[width] duration-(--motion-size) ease-out motion-reduce:transition-none"
        style={{ width: `${percent}%` }}
      />
    </span>
  );
}

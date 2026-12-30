type Props = {
  /** The digit. */
  digit: string;
  /** Its folder has gone: the key is kept, in the red. */
  broken?: boolean;
};

/** A destination key, drawn as a key: its digit in a `chip` square. DESIGN.md "Components". */
export function KeyChip({ digit, broken = false }: Props) {
  const tone = broken ? "text-danger-ink inset-ring-danger-ink" : "text-fg inset-ring-line";
  return (
    <span
      title={`Destination Key ${digit}`}
      className={`grid size-chip shrink-0 place-items-center rounded-box bg-ground font-bold text-ui inset-ring-(length:--outline) ${tone}`}
    >
      {digit}
    </span>
  );
}

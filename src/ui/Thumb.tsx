/** The classes a thumbnail's own element needs: its corner, and the hatch until a picture covers it. */
export const THUMB_FRAME = "group relative overflow-hidden rounded-control hatch";

type FaceProps = {
  src?: string;
  /** The pane is showing it. */
  current?: boolean;
};

/** What a filmstrip frame draws inside its own button: the picture, and a ring. */
export function ThumbFace({ src, current = false }: FaceProps) {
  return (
    <>
      {src && (
        <img
          src={src}
          alt=""
          draggable={false}
          decoding="async"
          className="size-full object-cover"
        />
      )}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-control ${current ? "inset-ring-2 inset-ring-in-pane" : "group-hover:inset-ring group-hover:inset-ring-line-strong"}`}
      />
    </>
  );
}

import { type CSSProperties, type ReactNode, useState } from "react";

type Props = {
  on: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
};

/**
 * A mark on a tile, growing in and out as it is turned on and off. One that has never been on draws
 * nothing, and one on from the start is simply there. DESIGN.md "Components".
 */
export function Mark({ on, className = "", style, children }: Props) {
  const [was, setWas] = useState({ on, eased: false });
  if (was.on !== on) setWas({ on, eased: true });
  if (!on && !was.eased) return null;
  return (
    <span
      aria-hidden="true"
      data-on={on}
      data-eased={was.eased || undefined}
      className={`tile-mark ${className}`}
      style={style}
    >
      {children}
    </span>
  );
}

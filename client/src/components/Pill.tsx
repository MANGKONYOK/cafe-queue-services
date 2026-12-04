import type { ReactNode } from "react";

const PINE = "rounded-full bg-pine/15 px-2 py-0.5 text-xs font-semibold text-pine";

export function Pill({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={className ? `${className} ${PINE}` : PINE} title={title}>
      {children}
    </span>
  );
}

/** F-05: "1 item" / "3 items" on a ticket that has items. */
export const itemCountLabel = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

export function OpenBadge({ open, className = "" }: { open: boolean; className?: string }) {
  const tone = open ? "bg-pine/15 text-pine" : "bg-walnut/10 text-walnut/60";
  return <span className={`${className} rounded-full ${tone} px-2 py-0.5 text-xs font-semibold`.trim()}>{open ? "OPEN" : "PAUSED"}</span>;
}

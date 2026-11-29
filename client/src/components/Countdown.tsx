import { useEffect, useState } from "react";

/** "m:ss left" until `deadline`, ticking every second (#28: the 60 s window to reach the counter). */
export function Countdown({ deadline, className }: { deadline: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const secs = Math.max(0, Math.ceil((new Date(deadline).getTime() - now) / 1000));
  return (
    <span className={className} aria-live="polite">
      {secs === 0 ? "time is up" : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")} left`}
    </span>
  );
}

/** Local clock time of an ISO timestamp, e.g. "16:00" (#28: the restore deadline). */
export const timeOfDay = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

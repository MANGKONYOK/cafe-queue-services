import { useEffect, useRef } from "react";

/** Calls `fn` now, every `ms` while the page is visible (SDS 3.1: every 10 seconds), and at once when it becomes visible (I-20). */
export function usePolling(fn: () => void, ms = 10_000) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const visible = () => document.visibilityState === "visible";
    const onVisible = () => visible() && ref.current();
    ref.current();
    const timer = setInterval(onVisible, ms);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms]);
}

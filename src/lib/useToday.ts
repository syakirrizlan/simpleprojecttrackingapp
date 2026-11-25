import { useEffect, useState } from "react";
import { todayIso } from "./format";

/** Today's date that updates after midnight, for apps left open for days. */
export function useToday(): string {
  const [today, setToday] = useState(todayIso);
  useEffect(() => {
    const tick = () => setToday(todayIso());
    const id = window.setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(id); document.removeEventListener("visibilitychange", tick); };
  }, []);
  return today;
}

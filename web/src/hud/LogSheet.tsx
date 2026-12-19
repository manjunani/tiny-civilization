import { useEffect, useRef } from "react";
import { useCivStore } from "../store";
import { EventLog } from "../ui/EventLog";

export function LogSheet() {
  const open = useCivStore((state) => state.logOpen);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open) ref.current?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <section ref={ref} className="log-sheet" aria-label="Event log" tabIndex={-1}>
      <EventLog onClose={() => useCivStore.getState().setLogOpen(false)} />
    </section>
  );
}

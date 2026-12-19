import { useCivStore } from "../store";
import { CitizenDrawer } from "./CitizenDrawer";
import { SettlementCard } from "./SettlementCard";

export function Drawer() {
  const selectedId = useCivStore((state) => state.selectedId);
  const settlementId = useCivStore((state) => state.selectedSettlement);
  if (selectedId === null && settlementId === null) return null;
  return (
    <aside className="drawer glass" aria-labelledby="drawer-title">
      {selectedId !== null ? <CitizenDrawer selectedId={selectedId} /> : <SettlementCard settlementId={settlementId as number} />}
    </aside>
  );
}

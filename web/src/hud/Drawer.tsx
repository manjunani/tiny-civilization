import { Suspense } from "react";
import { useCivStore } from "../store";
import { preloadable } from "../ui/preloadable";

export const CitizenDrawer = preloadable(() => import("./CitizenDrawer").then((module) => module.CitizenDrawer));
export const SettlementCard = preloadable(() => import("./SettlementCard").then((module) => module.SettlementCard));

function DrawerLoading({ title }: { title: string }) {
  return (
    <header className="drawer__header">
      <span className="hud-overline">{title}</span>
      <p className="empty">Opening…</p>
    </header>
  );
}

export function Drawer() {
  const selectedId = useCivStore((state) => state.selectedId);
  const settlementId = useCivStore((state) => state.selectedSettlement);
  if (selectedId === null && settlementId === null) return null;
  return (
    <aside className="drawer glass" aria-labelledby="drawer-title">
      <Suspense fallback={<DrawerLoading title={selectedId !== null ? `Citizen #${selectedId}` : "Settlement"} />}>
        {selectedId !== null ? <CitizenDrawer selectedId={selectedId} /> : <SettlementCard settlementId={settlementId as number} />}
      </Suspense>
    </aside>
  );
}

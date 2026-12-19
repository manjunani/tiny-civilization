import { useEffect, useRef } from "react";
import { useCivStore } from "../store";
import { MapScene } from "./scene";

export function MapView() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let scene: MapScene | null = null;
    let cancelled = false;
    MapScene.create(host)
      .then((created) => {
        if (cancelled) created.destroy();
        else scene = created;
      })
      .catch((error: unknown) => {
        const reason = error instanceof Error ? error.message : String(error);
        useCivStore.getState().pushNotice(`The map renderer failed to start: ${reason}`);
      });
    return () => {
      cancelled = true;
      scene?.destroy();
      scene = null;
    };
  }, []);

  return <div ref={hostRef} className="map-host" />;
}

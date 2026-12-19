import { useEffect, useRef } from "react";
import { drawOrganism } from "../map/speciesSprites";

export function SpeciesSprite({ body, size = 64, label }: { body: Uint8Array | null; size?: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * scale);
    canvas.height = Math.round(size * scale);
    if (body) drawOrganism(ctx, body, canvas.width);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, [body, size]);
  return <canvas ref={ref} className="species-sprite" style={{ width: size, height: size }} role="img" aria-label={label} />;
}

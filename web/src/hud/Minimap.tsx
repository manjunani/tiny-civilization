import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { mapApi, onCameraMove, type CameraView } from "../map/mapApi";
import { FALLBACK_CITIZEN_COLOR, OCCUPATION_COLORS, TILE_PX, TILE_STYLES, UNKNOWN_TILE_STYLE, hexColor } from "../map/palette";
import { useCivStore } from "../store";

const MAX_WIDTH = 220;
const MAX_HEIGHT = 120;
const MINIMAP_WATER = 0x143a5e;
const MINIMAP_REDRAW_MS = 100;

export function minimapScale(width: number, height: number): number {
  if (width <= 0 || height <= 0) return 1;
  return Math.min(MAX_WIDTH / width, MAX_HEIGHT / height);
}

export function Minimap() {
  const terrain = useCivStore((state) => state.terrain);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);

  useEffect(() => {
    const canvas = baseRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !terrain) return;
    const image = ctx.createImageData(terrain.width, terrain.height);
    for (let index = 0; index < terrain.width * terrain.height; index += 1) {
      const kind = terrain.tiles[index] ?? 0;
      const color = kind === 0 ? MINIMAP_WATER : (TILE_STYLES[kind] ?? UNKNOWN_TILE_STYLE).base;
      image.data[index * 4] = (color >> 16) & 0xff;
      image.data[index * 4 + 1] = (color >> 8) & 0xff;
      image.data[index * 4 + 2] = color & 0xff;
      image.data[index * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }, [terrain]);

  useEffect(() => {
    if (!terrain) return;
    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let drawnAt = Number.NEGATIVE_INFINITY;
    let camera: CameraView = useCivStore.getState().camera;
    const draw = () => {
      raf = 0;
      drawnAt = performance.now();
      const canvas = overlayRef.current;
      const ctx = canvas?.getContext("2d");
      if (!canvas || !ctx) return;
      const state = useCivStore.getState();
      const scale = canvas.width / terrain.width;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const settlement of state.frame?.settlements ?? []) {
        ctx.fillStyle = "#F5B83D";
        ctx.fillRect(settlement.x * scale - 2, settlement.y * scale - 2, 4, 4);
      }
      for (const citizen of state.frame?.citizens ?? []) {
        ctx.fillStyle = citizen.agent ? "#60A5FA" : hexColor(OCCUPATION_COLORS[citizen.occupation] ?? FALLBACK_CITIZEN_COLOR);
        ctx.fillRect(citizen.x * scale - 1, citizen.y * scale - 1, 2, 2);
      }
      const view = mapApi.viewSize();
      const worldTile = TILE_PX * camera.zoom;
      const left = (-camera.x / worldTile) * scale;
      const top = (-camera.y / worldTile) * scale;
      const width = (view.width / worldTile) * scale;
      const height = (view.height / worldTile) * scale;
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.max(4, width), Math.max(4, height));
    };
    const schedule = () => {
      if (raf !== 0 || timer !== null) return;
      const wait = MINIMAP_REDRAW_MS - (performance.now() - drawnAt);
      if (wait <= 0) {
        raf = requestAnimationFrame(draw);
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        if (raf === 0) raf = requestAnimationFrame(draw);
      }, wait);
    };
    schedule();
    const unsubscribe = useCivStore.subscribe((state, previous) => {
      if (state.camera !== previous.camera) camera = state.camera;
      if (state.camera !== previous.camera || state.frame !== previous.frame) schedule();
    });
    const stopCamera = onCameraMove((next) => {
      camera = next;
      schedule();
    });
    return () => {
      unsubscribe();
      stopCamera();
      if (raf) cancelAnimationFrame(raf);
      if (timer !== null) clearTimeout(timer);
    };
  }, [terrain]);

  if (!terrain) return null;
  const scale = minimapScale(terrain.width, terrain.height);
  const width = Math.round(terrain.width * scale);
  const height = Math.round(terrain.height * scale);

  const jump = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * terrain.width);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * terrain.height);
    mapApi.centerOnTile(Math.max(0, Math.min(terrain.width - 1, x)), Math.max(0, Math.min(terrain.height - 1, y)), !dragging.current);
  };

  return (
    <div
      className="minimap glass"
      style={{ width: width + 10, height: height + 10 }}
      role="img"
      aria-label="Minimap. Click or drag to move the view."
      onPointerDown={(event) => {
        dragging.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
        jump(event);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        dragging.current = true;
        jump(event);
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        dragging.current = false;
      }}
    >
      <canvas ref={baseRef} width={terrain.width} height={terrain.height} className="minimap__base" style={{ width, height }} />
      <canvas ref={overlayRef} width={width * 2} height={height * 2} className="minimap__overlay" style={{ width, height }} />
    </div>
  );
}

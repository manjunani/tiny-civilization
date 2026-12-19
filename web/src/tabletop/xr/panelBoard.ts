import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import { drawInspectorPanel, drawTickerPanel, drawTimePanel } from "../panels/draw";
import { BannerClock, buildPanelModels } from "../panels/feed";
import { PANEL_TEXTURE_H, PANEL_TEXTURE_W, PanelThrottle, panelLayout, panelTypeScale, type PanelId } from "../panels/layout";
import type { TabletopSource } from "../source";

interface PanelSurface {
  id: PanelId;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: CanvasTexture;
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  width: number;
}

const PANEL_RAISE_M = 0.012;

export class PanelBoard {
  readonly group = new Group();
  private readonly surfaces: PanelSurface[] = [];
  private readonly throttle = new PanelThrottle();
  private readonly banner = new BannerClock();
  private readonly unsubscribe: () => void;
  private note: string | null = null;
  private tableKey = "";
  private handledExpiry: number | null = null;

  constructor(private readonly source: TabletopSource) {
    this.group.name = "hud-panels";
    for (const id of ["time", "ticker", "inspector"] as const) {
      const canvas = document.createElement("canvas");
      canvas.width = PANEL_TEXTURE_W;
      canvas.height = PANEL_TEXTURE_H;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("This browser cannot draw the table panels.");
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.anisotropy = 4;
      const mesh = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
      mesh.name = `panel-${id}`;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.surfaces.push({ id, canvas, ctx, texture, mesh, width: 0.4 });
    }
    this.unsubscribe = source.onPanels(() => this.throttle.markDirty());
  }

  place(tableWidthM: number, tableDepthM: number): void {
    const key = `${tableWidthM.toFixed(4)}x${tableDepthM.toFixed(4)}`;
    if (key === this.tableKey) return;
    this.tableKey = key;
    for (const placement of panelLayout(tableWidthM, tableDepthM)) {
      const surface = this.surfaces.find((entry) => entry.id === placement.id);
      if (!surface) continue;
      surface.width = placement.width;
      surface.mesh.scale.set(placement.width, placement.height, 1);
      surface.mesh.position.set(placement.x, placement.y + PANEL_RAISE_M, placement.z);
      surface.mesh.rotation.x = -(placement.tiltDeg * Math.PI) / 180;
    }
    this.throttle.markDirty();
  }

  setNote(note: string | null): void {
    if (note === this.note) return;
    this.note = note;
    this.throttle.markDirty();
  }

  toggle(): boolean {
    this.group.visible = !this.group.visible;
    if (this.group.visible) this.throttle.markDirty();
    return this.group.visible;
  }

  update(now: number): void {
    if (!this.group.visible) return;
    const expiry = this.banner.expiresAt();
    if (expiry !== null && now >= expiry && expiry !== this.handledExpiry) {
      this.handledExpiry = expiry;
      this.throttle.markDirty();
    }
    if (!this.throttle.shouldDraw(now)) return;
    const inputs = this.source.panels();
    const models = buildPanelModels(inputs, this.note, this.banner.visible(inputs.bannerNonce, now));
    for (const surface of this.surfaces) {
      const type = panelTypeScale(surface.width);
      if (surface.id === "time") drawTimePanel(surface.ctx, models.time, type);
      else if (surface.id === "ticker") drawTickerPanel(surface.ctx, models.ticker, type);
      else drawInspectorPanel(surface.ctx, models.inspector, type);
      surface.texture.needsUpdate = true;
    }
  }

  dispose(): void {
    this.unsubscribe();
    for (const surface of this.surfaces) {
      surface.texture.dispose();
      surface.mesh.geometry.dispose();
      surface.mesh.material.dispose();
    }
    this.group.removeFromParent();
  }
}

import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineBasicMaterial, LineSegments, type Material } from "three";
import type { CitizenSummary, Settlement } from "../../sim/types";
import { continuousToLocal } from "../layout";
import { TRAIL_POINTS, TrailBuffer } from "../trails";
import type { TerrainField } from "./terrainField";

const MAX_CITIZEN_SEGMENTS = 256 * (TRAIL_POINTS - 1);
const MAX_LINKS = 128;
const TRAIL_LIFT_M = 0.0012;
const TRAIL_COLOR = [0.98, 0.93, 0.78] as const;
const LINK_COLOR = [0.96, 0.72, 0.24] as const;

export class TrailsLayer {
  readonly lines: LineSegments<BufferGeometry, LineBasicMaterial>;
  private readonly buffer = new TrailBuffer();
  private readonly positions = new Float32Array((MAX_CITIZEN_SEGMENTS + MAX_LINKS) * 2 * 3);
  private readonly colors = new Float32Array((MAX_CITIZEN_SEGMENTS + MAX_LINKS) * 2 * 3);
  private settlements: readonly Settlement[] = [];
  private dirty = true;

  constructor(private readonly field: TerrainField) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(this.positions, 3).setUsage(DynamicDrawUsage));
    geometry.setAttribute("color", new BufferAttribute(this.colors, 3).setUsage(DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    this.lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 1;
    this.lines.name = "settlement-trails";
    this.lines.visible = false;
  }

  record(citizens: readonly CitizenSummary[], settlements: readonly Settlement[]): void {
    const alive = new Set<number>();
    for (const citizen of citizens) {
      alive.add(citizen.id);
      this.buffer.push(citizen.id, citizen.x + 0.5, citizen.y + 0.5);
    }
    this.buffer.keepOnly(alive);
    this.settlements = settlements;
    this.dirty = true;
  }

  reset(): void {
    this.buffer.clear();
    this.dirty = true;
  }

  private point(x: number, y: number): [number, number, number] {
    const local = continuousToLocal(this.field.layout, x, y);
    return [local.x, this.field.surfaceAt(x, y) + TRAIL_LIFT_M, local.z];
  }

  update(visible: boolean): void {
    this.lines.visible = visible;
    if (!visible || !this.dirty) return;
    this.dirty = false;
    let vertex = 0;
    const limit = MAX_CITIZEN_SEGMENTS * 2;
    this.buffer.forEachSegment((segment) => {
      if (vertex >= limit) return;
      const brightness = 0.25 + 0.75 * segment.fade;
      const c = [TRAIL_COLOR[0] * brightness, TRAIL_COLOR[1] * brightness, TRAIL_COLOR[2] * brightness];
      this.positions.set([...this.point(segment.x0, segment.y0), ...this.point(segment.x1, segment.y1)], vertex * 3);
      this.colors.set([...c, ...c], vertex * 3);
      vertex += 2;
    });
    const byId = new Map(this.settlements.map((settlement) => [settlement.id, settlement]));
    let links = 0;
    for (const settlement of this.settlements) {
      if (links >= MAX_LINKS) break;
      const parent = settlement.parent === null ? undefined : byId.get(settlement.parent);
      if (!parent) continue;
      this.positions.set([...this.point(parent.x + 0.5, parent.y + 0.5), ...this.point(settlement.x + 0.5, settlement.y + 0.5)], vertex * 3);
      this.colors.set([...LINK_COLOR, ...LINK_COLOR], vertex * 3);
      vertex += 2;
      links += 1;
    }
    this.lines.geometry.setDrawRange(0, vertex);
    (this.lines.geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    (this.lines.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }

  get segmentCount(): number {
    return this.lines.geometry.drawRange.count / 2;
  }

  materials(): Material[] {
    return [this.lines.material];
  }

  dispose(): void {
    this.lines.geometry.dispose();
    this.lines.material.dispose();
  }
}

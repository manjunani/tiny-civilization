import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, PlaneGeometry, type Material } from "three";
import type { TerrainField } from "./terrainField";

const WATER_COLOR = 0x2f7fb0;
const WATER_OPACITY = 0.42;

export class TerrainMesh {
  readonly mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  readonly water: Mesh<PlaneGeometry, MeshLambertMaterial>;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly columns: number;
  private readonly rows: number;

  constructor(private readonly field: TerrainField) {
    const { layout } = field;
    this.columns = field.width + 1;
    this.rows = field.height + 1;
    const vertexCount = this.columns * this.rows;
    this.positions = new Float32Array(vertexCount * 3);
    this.colors = new Float32Array(vertexCount * 3);
    for (let row = 0; row < this.rows; row += 1) {
      for (let column = 0; column < this.columns; column += 1) {
        const at = (row * this.columns + column) * 3;
        this.positions[at] = column * layout.tile - layout.width / 2;
        this.positions[at + 2] = row * layout.tile - layout.depth / 2;
      }
    }
    const quads = field.width * field.height;
    const index = vertexCount > 65535 ? new Uint32Array(quads * 6) : new Uint16Array(quads * 6);
    let cursor = 0;
    for (let y = 0; y < field.height; y += 1) {
      for (let x = 0; x < field.width; x += 1) {
        const v0 = y * this.columns + x;
        const v1 = v0 + 1;
        const v2 = v0 + this.columns;
        const v3 = v2 + 1;
        index[cursor++] = v0;
        index[cursor++] = v2;
        index[cursor++] = v1;
        index[cursor++] = v1;
        index[cursor++] = v2;
        index[cursor++] = v3;
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new BufferAttribute(this.colors, 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true }));
    this.mesh.name = "terrain";
    this.refreshHeights();
    this.refreshColors();

    const waterGeometry = new PlaneGeometry(layout.width, layout.depth);
    waterGeometry.rotateX(-Math.PI / 2);
    this.water = new Mesh(
      waterGeometry,
      new MeshLambertMaterial({ color: WATER_COLOR, transparent: true, opacity: WATER_OPACITY, depthWrite: false }),
    );
    this.water.position.y = field.waterLevel;
    this.water.renderOrder = 1;
    this.water.name = "water";
  }

  private averaged(column: number, row: number, read: (x: number, y: number) => number): number {
    let sum = 0;
    let count = 0;
    for (let dy = -1; dy <= 0; dy += 1) {
      const y = row + dy;
      if (y < 0 || y >= this.field.height) continue;
      for (let dx = -1; dx <= 0; dx += 1) {
        const x = column + dx;
        if (x < 0 || x >= this.field.width) continue;
        sum += read(x, y);
        count += 1;
      }
    }
    return count === 0 ? 0 : sum / count;
  }

  refreshHeights(): void {
    for (let row = 0; row < this.rows; row += 1) {
      for (let column = 0; column < this.columns; column += 1) {
        const at = (row * this.columns + column) * 3;
        this.positions[at + 1] = this.averaged(column, row, (x, y) => this.field.groundAt(x, y));
      }
    }
    const geometry = this.mesh.geometry;
    (geometry.getAttribute("position") as BufferAttribute).needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }

  refreshColors(): void {
    const width = this.field.width;
    for (let row = 0; row < this.rows; row += 1) {
      for (let column = 0; column < this.columns; column += 1) {
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let dy = -1; dy <= 0; dy += 1) {
          const y = row + dy;
          if (y < 0 || y >= this.field.height) continue;
          for (let dx = -1; dx <= 0; dx += 1) {
            const x = column + dx;
            if (x < 0 || x >= width) continue;
            const color = this.field.colorAt(y * width + x);
            r += (color >> 16) & 0xff;
            g += (color >> 8) & 0xff;
            b += color & 0xff;
            count += 1;
          }
        }
        const at = (row * this.columns + column) * 3;
        const scale = count === 0 ? 0 : 1 / (count * 255);
        this.colors[at] = srgbToLinear(r * scale);
        this.colors[at + 1] = srgbToLinear(g * scale);
        this.colors[at + 2] = srgbToLinear(b * scale);
      }
    }
    (this.mesh.geometry.getAttribute("color") as BufferAttribute).needsUpdate = true;
  }

  materials(): Material[] {
    return [this.mesh.material, this.water.material];
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.water.geometry.dispose();
    this.water.material.dispose();
  }
}

export function srgbToLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

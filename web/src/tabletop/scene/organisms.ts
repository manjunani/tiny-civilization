import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineBasicMaterial,
  LineSegments,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  SRGBColorSpace,
  ShaderMaterial,
  type Material,
} from "three";
import { hueColor } from "../../origin/body";
import type { OriginFrameView, TileSummary } from "../../origin/types";
import { FrameClock } from "../frameClock";
import { LOD_STYLES, type Lod } from "../lod";
import { bondSegments, emptyPacked, packOrganisms, type PackedOrganisms } from "../organismPacker";
import type { TerrainField } from "./terrainField";

export const ORGANISM_CAPACITY = 6000;
const MAX_BONDS = 4000;
const LIFT_M = 0.0004;

const VERTEX = `
attribute vec3 aPrev;
attribute vec3 aNext;
attribute vec3 aColor;
attribute float aSize;
uniform float uBlend;
uniform float uLift;
varying vec3 vColor;
varying vec2 vUv;
#include <clipping_planes_pars_vertex>
void main() {
  vec3 center = mix(aPrev, aNext, uBlend);
  vec3 local = center + vec3(position.x * aSize, uLift, position.z * aSize);
  vec4 mvPosition = modelViewMatrix * vec4(local, 1.0);
  vColor = aColor;
  vUv = uv;
  gl_Position = projectionMatrix * mvPosition;
  #include <clipping_planes_vertex>
}
`;

const FRAGMENT = `
varying vec3 vColor;
varying vec2 vUv;
#include <clipping_planes_pars_fragment>
void main() {
  #include <clipping_planes_fragment>
  vec2 d = vUv - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  float rim = smoothstep(0.12, 0.25, r);
  gl_FragColor = vec4(mix(vColor, vColor * 0.45, rim), 1.0);
}
`;

function quad(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array([-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5]), 3));
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex([0, 2, 1, 0, 3, 2]);
  return geometry;
}

export class OrganismLayer {
  readonly dots: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly bonds: LineSegments<BufferGeometry, LineBasicMaterial>;
  readonly density: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private packed: PackedOrganisms;
  private readonly clock = new FrameClock();
  private readonly bondPositions = new Float32Array(MAX_BONDS * 6);
  private readonly densityData: Uint8Array;
  private readonly densityTexture: DataTexture;
  private readonly material: ShaderMaterial;
  private readonly blend = { value: 1 };
  private frame: OriginFrameView | null = null;

  constructor(private readonly field: TerrainField) {
    this.packed = emptyPacked(initialCapacity(field));
    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uBlend: this.blend, uLift: { value: LIFT_M } },
      clipping: true,
    });
    this.dots = new Mesh(this.buildGeometry(this.packed), this.material);
    this.dots.frustumCulled = false;
    this.dots.name = "organisms";
    this.dots.renderOrder = 2;

    const bondGeometry = new BufferGeometry();
    const bondAttribute = new BufferAttribute(this.bondPositions, 3);
    bondAttribute.setUsage(DynamicDrawUsage);
    bondGeometry.setAttribute("position", bondAttribute);
    bondGeometry.setDrawRange(0, 0);
    this.bonds = new LineSegments(bondGeometry, new LineBasicMaterial({ color: 0xe5f4ff, transparent: true, opacity: 0.6 }));
    this.bonds.frustumCulled = false;
    this.bonds.name = "organism-bonds";

    this.densityData = new Uint8Array(field.width * field.height * 4);
    this.densityTexture = new DataTexture(this.densityData, field.width, field.height, RGBAFormat);
    this.densityTexture.magFilter = LinearFilter;
    this.densityTexture.minFilter = LinearFilter;
    this.densityTexture.colorSpace = SRGBColorSpace;
    this.densityTexture.flipY = false;
    this.densityTexture.needsUpdate = true;
    const plane = new PlaneGeometry(field.layout.width, field.layout.depth);
    plane.rotateX(-Math.PI / 2);
    this.density = new Mesh(plane, new MeshBasicMaterial({ map: this.densityTexture, transparent: true, depthWrite: false }));
    this.density.position.y = field.waterLevel + LIFT_M;
    this.density.renderOrder = 2;
    this.density.name = "organism-density";
  }

  private buildGeometry(packed: PackedOrganisms): InstancedBufferGeometry {
    const base = quad();
    const geometry = new InstancedBufferGeometry();
    geometry.index = base.index;
    geometry.setAttribute("position", base.getAttribute("position"));
    geometry.setAttribute("uv", base.getAttribute("uv"));
    const attributes: [string, Float32Array, number][] = [
      ["aPrev", packed.prev, 3],
      ["aNext", packed.next, 3],
      ["aColor", packed.color, 3],
      ["aSize", packed.size, 1],
    ];
    for (const [name, array, size] of attributes) {
      const attribute = new InstancedBufferAttribute(array, size);
      attribute.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
    }
    geometry.instanceCount = packed.count;
    return geometry;
  }

  setFrame(frame: OriginFrameView | null, now: number): void {
    this.frame = frame;
    if (!frame) {
      this.packed.count = 0;
      this.dots.geometry.instanceCount = 0;
      this.bonds.geometry.setDrawRange(0, 0);
      this.densityData.fill(0);
      this.densityTexture.needsUpdate = true;
      return;
    }
    this.clock.arrived(now);
    const before = this.packed;
    this.packed = packOrganisms(before, frame, frame.count, this.field.layout, (x, y) => this.field.surfaceAt(x, y));
    if (this.packed !== before) {
      const old = this.dots.geometry;
      this.dots.geometry = this.buildGeometry(this.packed);
      old.dispose();
    } else {
      for (const name of ["aPrev", "aNext", "aColor", "aSize"]) {
        const attribute = this.dots.geometry.getAttribute(name) as InstancedBufferAttribute;
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, this.packed.count * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
    this.dots.geometry.instanceCount = this.packed.count;
    const segments = bondSegments(frame, frame.count, this.packed, this.field.layout, this.bondPositions);
    const position = this.bonds.geometry.getAttribute("position") as BufferAttribute;
    position.clearUpdateRanges();
    position.addUpdateRange(0, segments * 6);
    position.needsUpdate = true;
    this.bonds.geometry.setDrawRange(0, segments * 2);
    this.paintDensity(frame.tiles);
  }

  private paintDensity(tiles: TileSummary): void {
    const data = this.densityData;
    data.fill(0);
    const width = Math.min(tiles.width, this.field.width);
    const height = Math.min(tiles.height, this.field.height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const tile = y * tiles.width + x;
        const count = tiles.density[tile] ?? 0;
        if (count === 0) continue;
        const rgb = hueColor(tiles.dominantHue[tile] ?? 0, 0.8, 0.6);
        const at = ((this.field.height - 1 - y) * this.field.width + x) * 4;
        data[at] = (rgb >> 16) & 0xff;
        data[at + 1] = (rgb >> 8) & 0xff;
        data[at + 2] = rgb & 0xff;
        data[at + 3] = Math.min(255, 70 + count * 24);
      }
    }
    this.densityTexture.needsUpdate = true;
  }

  update(now: number, lod: Lod, active: boolean): void {
    const style = LOD_STYLES[lod];
    const hasFrame = active && this.frame !== null;
    this.dots.visible = hasFrame && style.organismDots;
    this.bonds.visible = hasFrame && style.bonds;
    this.density.visible = hasFrame && style.density;
    this.blend.value = this.clock.blend(now);
  }

  get count(): number {
    return this.packed.count;
  }

  materials(): Material[] {
    return [this.material, this.bonds.material, this.density.material];
  }

  dispose(): void {
    this.dots.geometry.dispose();
    this.material.dispose();
    this.bonds.geometry.dispose();
    this.bonds.material.dispose();
    this.density.geometry.dispose();
    this.density.material.dispose();
    this.densityTexture.dispose();
  }
}

function initialCapacity(field: TerrainField): number {
  return field.map === "Earth" ? ORGANISM_CAPACITY : ORGANISM_CAPACITY / 2;
}

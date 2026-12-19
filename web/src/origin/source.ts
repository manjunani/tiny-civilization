import type { CivModule, WasmFunction } from "../sim/civModule";
import type { TerrainView } from "../sim/types";
import { FIELD_KINDS, type FieldKind, type OriginConfig } from "./types";

export interface OriginSource {
  readonly preview: boolean;
  init(config: OriginConfig): void;
  step(ticks: number): void;
  terrain(): TerrainView;
  frame(): Uint8Array;
  inspect(x: number, y: number): unknown;
  tree(): unknown;
  fields(kind: FieldKind): Uint8Array;
}

const ORIGIN_EXPORTS = [
  "tc_origin_init",
  "tc_origin_step",
  "tc_origin_terrain",
  "tc_origin_frame",
  "tc_origin_inspect",
  "tc_origin_tree",
  "tc_origin_fields",
] as const;

type OriginExportName = (typeof ORIGIN_EXPORTS)[number];

export function wasmHasOrigin(civ: CivModule): boolean {
  return civ.exportedFunction("tc_origin_init") !== null;
}

export class WasmOriginSource implements OriginSource {
  readonly preview = false;
  private readonly calls: Record<OriginExportName, WasmFunction>;

  constructor(private readonly civ: CivModule) {
    const missing: string[] = [];
    const calls = {} as Record<OriginExportName, WasmFunction>;
    for (const name of ORIGIN_EXPORTS) {
      const call = civ.exportedFunction(name);
      if (call) calls[name] = call;
      else missing.push(name);
    }
    if (missing.length > 0) throw new Error(`This civ.wasm has only part of Origin mode; missing ${missing.join(", ")}. Rebuild it.`);
    this.calls = calls;
  }

  private json(ptr: number, what: string): unknown {
    const text = this.civ.readOutputText(ptr);
    if (text.length === 0) throw new Error(`${what} returned nothing: ${this.civ.lastError()}`);
    return JSON.parse(text) as unknown;
  }

  init(config: OriginConfig): void {
    const status = this.civ.withTextInput(JSON.stringify(config), (ptr, len) => this.calls.tc_origin_init(ptr, len));
    if (status !== 0) throw new Error(`tc_origin_init failed: ${this.civ.lastError()}`);
  }

  step(ticks: number): void {
    this.calls.tc_origin_step(ticks);
  }

  terrain(): TerrainView {
    return this.json(this.calls.tc_origin_terrain(), "tc_origin_terrain") as TerrainView;
  }

  frame(): Uint8Array {
    const bytes = this.civ.readOutputBytes(this.calls.tc_origin_frame());
    if (bytes.length === 0) throw new Error(`tc_origin_frame returned nothing: ${this.civ.lastError()}`);
    return bytes;
  }

  inspect(x: number, y: number): unknown {
    const text = this.civ.readOutputText(this.calls.tc_origin_inspect(x, y));
    return text.length === 0 ? null : (JSON.parse(text) as unknown);
  }

  tree(): unknown {
    return this.json(this.calls.tc_origin_tree(), "tc_origin_tree");
  }

  fields(kind: FieldKind): Uint8Array {
    const call = this.calls.tc_origin_fields;
    const ptr = call.length >= 2 ? this.civ.withTextInput(kind, (input, len) => call(input, len)) : call(FIELD_KINDS.indexOf(kind));
    return this.civ.readOutputBytes(ptr);
  }
}

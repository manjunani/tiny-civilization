import type { CivModule, WasmFunction } from "../sim/civModule";
import type { Frame } from "../sim/types";
import { decodeCosmosFrame, decodeStars } from "./codec";
import {
  COSMOS_EXPORTS,
  STATIC_KINDS,
  type BodyTable,
  type CosmosExportName,
  type CosmosFrameView,
  type CosmosStaticKind,
  type CosmosView,
  type StarTable,
  type UniverseSummary,
} from "./contract";
import { normalizeBodies, normalizeCosmos, normalizeUniverseSummary } from "./normalize";

export interface CosmosSource {
  readonly preview: boolean;
  decorateFrame(frame: Frame): Frame;
  cosmos(): CosmosView;
  bodies(): BodyTable;
  stars(): StarTable;
  frame(): CosmosFrameView | null;
  step(turns: number): void;
  enterEons(): string | null;
  universeSummary(): UniverseSummary;
  slotCosmos(slot: number): CosmosView | null;
}

export function wasmHasCosmos(civ: Pick<CivModule, "exportedFunction">): boolean {
  return civ.exportedFunction("tc_cosmos") !== null;
}

export type CosmosCommandRunner = (command: { type: "EnterEons" }) => string | null;

export class WasmCosmosSource implements CosmosSource {
  readonly preview = false;
  private readonly calls: Record<CosmosExportName, WasmFunction>;

  constructor(
    private readonly civ: CivModule,
    private readonly runCommand: CosmosCommandRunner,
  ) {
    const missing: string[] = [];
    const calls = {} as Record<CosmosExportName, WasmFunction>;
    for (const name of COSMOS_EXPORTS) {
      const call = civ.exportedFunction(name);
      if (call) calls[name] = call;
      else missing.push(name);
    }
    if (missing.length > 0) throw new Error(`This civ.wasm has only part of the Kardashev exports; missing ${missing.join(", ")}. Rebuild it.`);
    this.calls = calls;
  }

  private text(ptr: number, what: string): unknown {
    const value = this.civ.readOutputText(ptr);
    if (value.length === 0) throw new Error(`${what} returned nothing: ${this.civ.lastError()}`);
    return JSON.parse(value) as unknown;
  }

  private staticBytes(kind: CosmosStaticKind): number {
    const call = this.calls.tc_cosmos_static;
    return call.length >= 2 ? this.civ.withTextInput(kind, (input, len) => call(input, len)) : call(STATIC_KINDS.indexOf(kind));
  }

  decorateFrame(frame: Frame): Frame {
    return frame;
  }

  cosmos(): CosmosView {
    return normalizeCosmos(this.text(this.calls.tc_cosmos(), "tc_cosmos"));
  }

  bodies(): BodyTable {
    return normalizeBodies(this.text(this.staticBytes("bodies"), "tc_cosmos_static(bodies)"));
  }

  stars(): StarTable {
    return decodeStars(this.civ.readOutputBytes(this.staticBytes("stars")));
  }

  frame(): CosmosFrameView | null {
    const bytes = this.civ.readOutputBytes(this.calls.tc_cosmos_frame());
    return bytes.length === 0 ? null : decodeCosmosFrame(bytes);
  }

  step(turns: number): void {
    this.calls.tc_cosmos_step(Math.max(0, Math.floor(turns)));
  }

  enterEons(): string | null {
    return this.runCommand({ type: "EnterEons" });
  }

  universeSummary(): UniverseSummary {
    return normalizeUniverseSummary(this.text(this.calls.tc_universe_summary(), "tc_universe_summary"));
  }

  slotCosmos(slot: number): CosmosView | null {
    const value = this.civ.readOutputText(this.calls.tc_slot_cosmos(slot));
    return value.length === 0 ? null : normalizeCosmos(JSON.parse(value) as unknown);
  }
}

export async function createCosmosSource(civ: CivModule, runCommand: CosmosCommandRunner): Promise<CosmosSource> {
  if (wasmHasCosmos(civ)) return new WasmCosmosSource(civ, runCommand);
  const { PreviewCosmosSource } = await import("./preview/previewSource");
  return new PreviewCosmosSource();
}

import type {
  ChronicleEntry,
  CitizenDetail,
  Command,
  Config,
  Frame,
  HeadlessResult,
  TerrainView,
  WasmImportInfo,
} from "./types";

interface CoreExports {
  memory: WebAssembly.Memory;
  tc_alloc(len: number): number;
  tc_free(ptr: number, len: number): void;
  tc_init(ptr: number, len: number): number;
  tc_step(n: number): void;
  tc_terrain(): number;
  tc_frame(): number;
  tc_inspect(citizenId: number): number;
  tc_command(ptr: number, len: number): number;
  tc_error(): number;
  tc_out_len(): number;
}

interface WaveTwoExports {
  tc_chronicle(): number;
  tc_run_headless(ptr: number, len: number, years: number): number;
  tc_fork(): number;
  tc_slot_step(slot: number, n: number): void;
  tc_slot_frame(slot: number): number;
  tc_slot_command(slot: number, ptr: number, len: number): number;
  tc_slot_drop(slot: number): void;
}

interface SagaExports {
  tc_story(): number;
  tc_capsule(): number;
  tc_capsule_import(ptr: number, len: number): number;
}

type CivExports = CoreExports & Partial<WaveTwoExports> & Partial<SagaExports> & Record<string, unknown>;

export type WasmFunction = (...args: number[]) => number;

const CORE_EXPORTS = [
  "memory",
  "tc_alloc",
  "tc_free",
  "tc_init",
  "tc_step",
  "tc_terrain",
  "tc_frame",
  "tc_inspect",
  "tc_command",
  "tc_error",
  "tc_out_len",
] as const;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const MISSING_WASM_HINT =
  "Build it with scripts/build-wasm.sh (writes web/public/civ.wasm), or switch to Live server mode.";

type OptionalExports = WaveTwoExports & SagaExports;

function requireExport<K extends keyof OptionalExports>(exports: CivExports, name: K): OptionalExports[K] {
  const value = exports[name];
  if (typeof value !== "function") {
    throw new Error(`This civ.wasm has no ${name}. Rebuild it from the current civ-wasm crate.`);
  }
  return value.bind(exports) as OptionalExports[K];
}

export class CivModule {
  constructor(
    private readonly exports: CivExports,
    readonly imports: WasmImportInfo[],
  ) {}

  private readOutput(ptr: number): string {
    const length = this.exports.tc_out_len();
    if (ptr === 0 || length === 0) return "";
    const view = new Uint8Array(this.exports.memory.buffer, ptr, length);
    return decoder.decode(view);
  }

  readOutputText(ptr: number): string {
    return this.readOutput(ptr);
  }

  readOutputBytes(ptr: number): Uint8Array {
    const length = this.exports.tc_out_len();
    if (ptr === 0 || length === 0) return new Uint8Array(0);
    return new Uint8Array(this.exports.memory.buffer, ptr, length).slice();
  }

  exportedFunction(name: string): WasmFunction | null {
    const value = this.exports[name];
    return typeof value === "function" ? (value as WasmFunction) : null;
  }

  withTextInput<T>(text: string, call: (ptr: number, len: number) => T): T {
    return this.withInput(text, call);
  }

  private withInput<T>(json: string, call: (ptr: number, len: number) => T): T {
    const bytes = encoder.encode(json);
    const length = bytes.length;
    const ptr = this.exports.tc_alloc(length);
    new Uint8Array(this.exports.memory.buffer, ptr, length).set(bytes);
    try {
      return call(ptr, length);
    } finally {
      this.exports.tc_free(ptr, length);
    }
  }

  private parseOutput<T>(ptr: number, what: string): T {
    const text = this.readOutput(ptr);
    if (text.length === 0) throw new Error(`${what} returned nothing: ${this.lastError()}`);
    return JSON.parse(text) as T;
  }

  lastError(): string {
    const text = this.readOutput(this.exports.tc_error());
    return text.length > 0 ? text : "unknown error";
  }

  init(config: Config): void {
    const status = this.withInput(JSON.stringify(config), (ptr, len) => this.exports.tc_init(ptr, len));
    if (status !== 0) throw new Error(`tc_init failed: ${this.lastError()}`);
  }

  step(n: number): void {
    this.exports.tc_step(n);
  }

  terrain(): TerrainView {
    return JSON.parse(this.readOutput(this.exports.tc_terrain())) as TerrainView;
  }

  frame(): Frame {
    return JSON.parse(this.readOutput(this.exports.tc_frame())) as Frame;
  }

  inspect(citizenId: number): CitizenDetail | null {
    const text = this.readOutput(this.exports.tc_inspect(citizenId));
    if (text.length === 0) return null;
    return JSON.parse(text) as CitizenDetail | null;
  }

  command(command: Command): string | null {
    const status = this.withInput(JSON.stringify(command), (ptr, len) => this.exports.tc_command(ptr, len));
    return status === 0 ? null : this.lastError();
  }

  chronicle(): ChronicleEntry[] {
    const call = requireExport(this.exports, "tc_chronicle");
    const parsed = this.parseOutput<unknown>(call(), "tc_chronicle");
    return Array.isArray(parsed) ? (parsed as ChronicleEntry[]) : [];
  }

  story(): unknown {
    const text = this.readOutput(requireExport(this.exports, "tc_story")());
    return text.length === 0 ? null : (JSON.parse(text) as unknown);
  }

  capsule(): { text: string | null; error: string | null } {
    const text = this.readOutput(requireExport(this.exports, "tc_capsule")());
    if (text.length === 0 || text === "null") return { text: null, error: this.lastError() };
    return { text, error: null };
  }

  capsuleImport(text: string): string | null {
    const call = requireExport(this.exports, "tc_capsule_import");
    const status = this.withInput(text, (ptr, len) => call(ptr, len));
    return status === 0 ? null : this.lastError();
  }

  runHeadless(config: Config, years: number): HeadlessResult {
    const call = requireExport(this.exports, "tc_run_headless");
    const ptr = this.withInput(JSON.stringify(config), (input, len) => call(input, len, years));
    return this.parseOutput<HeadlessResult>(ptr, "tc_run_headless");
  }

  fork(): number {
    const slot = requireExport(this.exports, "tc_fork")();
    if (slot < 1 || slot > 3) throw new Error(`Fork failed: ${this.lastError()}`);
    return slot;
  }

  slotStep(slot: number, n: number): void {
    requireExport(this.exports, "tc_slot_step")(slot, n);
  }

  slotFrame(slot: number): Frame {
    const call = requireExport(this.exports, "tc_slot_frame");
    const parsed = this.parseOutput<Frame | null>(call(slot), `tc_slot_frame(${slot})`);
    if (typeof parsed !== "object" || parsed === null) {
      throw new Error(`Fork ${slot} is empty: it was dropped or never created. Fork the world again.`);
    }
    return parsed;
  }

  slotCommand(slot: number, command: Command): string | null {
    const call = requireExport(this.exports, "tc_slot_command");
    const status = this.withInput(JSON.stringify(command), (ptr, len) => call(slot, ptr, len));
    return status === 0 ? null : this.lastError();
  }

  slotDrop(slot: number): void {
    requireExport(this.exports, "tc_slot_drop")(slot);
  }
}

export const CIV_WASM_HASH = typeof __CIV_WASM_HASH__ === "undefined" ? "" : __CIV_WASM_HASH__;

export function versionedPath(path: string, hash: string): string {
  return hash.length > 0 ? `${path}?v=${hash}` : path;
}

export function wasmUrl(locationHref: string): string {
  return new URL(versionedPath(`${import.meta.env.BASE_URL}civ.wasm`, CIV_WASM_HASH), locationHref).href;
}

const WASM_BYTES_WITHOUT_BUILD_SIZE = 2_200_000;

export function expectedWasmBytes(builtSize: unknown): number {
  return typeof builtSize === "number" && Number.isInteger(builtSize) && builtSize > 0 ? builtSize : WASM_BYTES_WITHOUT_BUILD_SIZE;
}

export const EXPECTED_WASM_BYTES = expectedWasmBytes(typeof __CIV_WASM_BYTES__ === "undefined" ? null : __CIV_WASM_BYTES__);

export type WasmProgress = (loaded: number, total: number) => void;

export function progressTotal(contentLength: string | null, encoding: string | null, loaded: number): number {
  const length = Number(contentLength);
  const identity = encoding === null || encoding.trim() === "" || encoding.trim().toLowerCase() === "identity";
  const base = identity && Number.isFinite(length) && length > 0 ? length : EXPECTED_WASM_BYTES;
  return Math.max(base, loaded);
}

export function countedResponse(response: Response, onProgress?: WasmProgress): Response {
  if (!onProgress || !response.body) return response;
  const contentLength = response.headers.get("content-length");
  const encoding = response.headers.get("content-encoding");
  const reader = response.body.getReader();
  let loaded = 0;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        onProgress(loaded, loaded);
        controller.close();
        return;
      }
      loaded += value.byteLength;
      onProgress(loaded, progressTotal(contentLength, encoding, loaded));
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(stream, { status: response.status, statusText: response.statusText, headers: response.headers });
}

export function hasWasmMagic(bytes: ArrayBuffer): boolean {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  return head.length === 4 && head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d;
}

async function compileCivModule(url: string, onProgress?: WasmProgress): Promise<WebAssembly.Module> {
  try {
    const response = countedResponse(await fetch(url), onProgress);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("application/wasm")) return await WebAssembly.compileStreaming(response);
    const bytes = await response.arrayBuffer();
    if (!hasWasmMagic(bytes)) throw new Error("the response is not a WebAssembly binary");
    return await WebAssembly.compile(bytes);
  } catch (streamingError) {
    const fetched = await fetch(url).catch(() => null);
    const response = fetched && fetched.ok ? countedResponse(fetched, onProgress) : fetched;
    if (!response || !response.ok) {
      throw new Error(`civ.wasm is missing at ${url}. ${MISSING_WASM_HINT}`);
    }
    const bytes = await response.arrayBuffer();
    if (!hasWasmMagic(bytes)) {
      throw new Error(`civ.wasm is missing at ${url} (the server returned something else). ${MISSING_WASM_HINT}`);
    }
    try {
      return await WebAssembly.compile(bytes);
    } catch (compileError) {
      const reason = compileError instanceof Error ? compileError.message : String(compileError);
      const firstReason = streamingError instanceof Error ? streamingError.message : String(streamingError);
      throw new Error(`civ.wasm could not be compiled: ${reason} (${firstReason})`);
    }
  }
}

export function listImports(module: WebAssembly.Module): WasmImportInfo[] {
  return WebAssembly.Module.imports(module).map((descriptor) => ({
    module: descriptor.module,
    name: descriptor.name,
    kind: descriptor.kind,
  }));
}

function stubImports(imports: readonly WasmImportInfo[]): WebAssembly.Imports {
  const result: Record<string, Record<string, WebAssembly.ImportValue>> = {};
  for (const descriptor of imports) {
    if (descriptor.kind !== "function") {
      throw new Error(`civ.wasm needs an unsupported import ${descriptor.module}.${descriptor.name} (${descriptor.kind})`);
    }
    const namespace = (result[descriptor.module] ??= {});
    namespace[descriptor.name] = () => {
      throw new Error(`civ.wasm called the unexpected import ${descriptor.module}.${descriptor.name}`);
    };
  }
  return result;
}

function asCivExports(exports: WebAssembly.Exports): CivExports {
  const missing = CORE_EXPORTS.filter((name) => !(name in exports));
  if (missing.length > 0) throw new Error(`civ.wasm is missing exports: ${missing.join(", ")}`);
  return exports as unknown as CivExports;
}

export async function loadCivModule(
  locationHref: string,
  onImports?: (imports: WasmImportInfo[]) => void,
  onProgress?: WasmProgress,
  bytes: ArrayBuffer | null = null,
): Promise<CivModule> {
  const prefetched = bytes !== null && hasWasmMagic(bytes) ? await WebAssembly.compile(bytes).catch(() => null) : null;
  const module = prefetched ?? (await compileCivModule(wasmUrl(locationHref), onProgress));
  const imports = listImports(module);
  onImports?.(imports);
  const instance = await WebAssembly.instantiate(module, stubImports(imports));
  return new CivModule(asCivExports(instance.exports), imports);
}

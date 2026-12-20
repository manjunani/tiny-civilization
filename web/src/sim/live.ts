import { CompactDecoder } from "./compact";
import { isLiveCitizenDetail, isLiveFrame, isLiveTerrain, liveChronicle, spectatorMessageKind } from "./liveGuard";
import { ACTIVITY_MESSAGE, activityDue, budgetRefusal, budgetSpent, serverNotice, type ServerNotice } from "./liveNotice";
import { fillFrameDelta } from "./frameDelta";
import { normalizeTerrain } from "./normalize";
import type { ChronicleEntry, CitizenDetail, Frame, SpectatorMessage, TerrainView } from "./types";

export interface LiveHandlers {
  onTerrain(terrain: TerrainView): void;
  onFrame(frame: Frame): void;
  onStatus(status: "connecting" | "live" | "closed" | "ended"): void;
  onError(message: string): void;
  onNotice(message: string): void;
  onAgents?(roll: unknown): void;
  onAgentNotice?(notice: unknown): void;
  onPoll?(message: unknown): void;
}

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 10000;
export const REPAIR_INTERVAL_MS = 15000;

export function reconnectDelay(attempt: number, random: () => number = Math.random): number {
  const steps = Math.max(0, Math.min(16, Math.floor(attempt)));
  const backoff = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** steps);
  const spread = Math.min(1, Math.max(0, random()));
  return Math.round(backoff * (0.5 + spread));
}

export function normalizeBaseUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (trimmed.length === 0) throw new Error("Enter a server URL, for example http://localhost:8787");
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const url = new URL(withScheme);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Unsupported server URL scheme ${url.protocol}`);
  }
  return url.href.replace(/\/+$/, "");
}

export function toWebSocketUrl(baseUrl: string, path: string): string {
  const url = new URL(path, `${baseUrl}/`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

export class LiveConnection {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private disposed = false;
  private warnedMalformed = false;
  private ended = false;
  private lastActivitySent: number | null = null;
  private lastFrame: Record<string, unknown> | null = null;
  private readonly decoder = new CompactDecoder();
  private repairing = false;
  private lastRepairAt = Number.NEGATIVE_INFINITY;
  private readonly abort = new AbortController();

  constructor(
    readonly baseUrl: string,
    private readonly handlers: LiveHandlers,
  ) {}

  async start(): Promise<void> {
    this.handlers.onStatus("connecting");
    this.watchActivity();
    try {
      const terrain = await this.getJson<unknown>("/api/world");
      if (this.disposed) return;
      if (isLiveTerrain(terrain)) this.handlers.onTerrain(normalizeTerrain(terrain));
      else this.handlers.onError(`${this.baseUrl} sent a map this client cannot read.`);
    } catch (error) {
      if (this.disposed) return;
      const refusal = error instanceof HttpError ? budgetRefusal(error.status, error.body) : null;
      if (refusal !== null) {
        this.end(refusal);
        return;
      }
      this.handlers.onError(`Could not reach ${this.baseUrl}: ${describe(error)}`);
    }
    this.openSocket();
  }

  noteActivity(now: number = Date.now()): void {
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN || !activityDue(this.lastActivitySent, now)) return;
    this.lastActivitySent = now;
    socket.send(ACTIVITY_MESSAGE);
  }

  async inspect(citizenId: number): Promise<CitizenDetail | null> {
    try {
      const detail = await this.getJson<unknown>(`/api/citizens/${encodeURIComponent(String(citizenId))}`);
      return isLiveCitizenDetail(detail) ? detail : null;
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return null;
      throw error;
    }
  }

  async agents(): Promise<unknown> {
    return this.getJson<unknown>("/api/agents");
  }

  async recap(): Promise<unknown> {
    try {
      return await this.getJson<unknown>("/api/chronicle/recap");
    } catch (error) {
      if (error instanceof HttpError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  async story(): Promise<unknown> {
    try {
      return await this.getJson<unknown>("/api/chronicle/arcs");
    } catch (error) {
      if (error instanceof HttpError && (error.status === 404 || error.status === 405)) return null;
      throw error;
    }
  }

  sendVote(text: string): boolean {
    const socket = this.socket;
    if (socket === null || socket.readyState !== WebSocket.OPEN || text.length > 200) return false;
    socket.send(text);
    return true;
  }

  async chronicle(): Promise<ChronicleEntry[]> {
    const body = await this.getJson<unknown>("/api/chronicle");
    if (Array.isArray(body)) return liveChronicle(body);
    if (typeof body === "object" && body !== null) {
      const wrapped = (body as { entries?: unknown; chronicle?: unknown }).entries ?? (body as { chronicle?: unknown }).chronicle;
      if (Array.isArray(wrapped)) return liveChronicle(wrapped);
    }
    throw new Error("The server's chronicle has an unexpected shape.");
  }

  dispose(): void {
    this.disposed = true;
    this.abort.abort();
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.close();
    }
  }

  private async getJson<T>(path: string): Promise<T> {
    const response = await fetch(new URL(path, `${this.baseUrl}/`), {
      signal: this.abort.signal,
      credentials: "omit",
      cache: "no-store",
    });
    if (!response.ok) {
      const body: unknown = await response.json().catch(() => null);
      throw new HttpError(response.status, `${path} returned HTTP ${response.status}`, body);
    }
    return (await response.json()) as T;
  }

  private watchActivity(): void {
    if (typeof window === "undefined") return;
    const note = () => this.noteActivity();
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, note, { passive: true, signal: this.abort.signal });
  }

  private end(notice: ServerNotice): void {
    if (this.ended) return;
    this.ended = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.handlers.onNotice(notice.message);
    this.handlers.onStatus("ended");
  }

  private async checkBudget(): Promise<boolean> {
    try {
      const spent = budgetSpent(await this.getJson<unknown>("/health"));
      if (spent === null || this.disposed) return false;
      this.end(spent);
      return true;
    } catch {
      return false;
    }
  }

  private openSocket(): void {
    if (this.disposed) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(toWebSocketUrl(this.baseUrl, "/ws"));
    } catch (error) {
      this.handlers.onError(`WebSocket failed: ${describe(error)}`);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    let opened = false;
    socket.onopen = () => {
      opened = true;
      this.reconnectAttempts = 0;
      this.lastActivitySent = null;
      this.handlers.onStatus("live");
    };
    socket.onmessage = (message: MessageEvent) => {
      if (typeof message.data !== "string") return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(message.data);
      } catch {
        return;
      }
      const notice = serverNotice(parsed);
      if (notice !== null) {
        this.end(notice);
        return;
      }
      const kind = typeof parsed === "object" && parsed !== null ? (parsed as { type?: unknown }).type : undefined;
      if (kind === "agents") {
        this.handlers.onAgents?.((parsed as { agents?: unknown }).agents);
        return;
      }
      if (kind === "agent_notice") {
        this.handlers.onAgentNotice?.(parsed);
        return;
      }
      if (kind === "poll" || kind === "poll_result" || kind === "vote_result") {
        this.handlers.onPoll?.(parsed);
        return;
      }
      const shape = spectatorMessageKind(parsed);
      if (shape === "unknown") return;
      if (shape === "malformed") {
        this.reportMalformed();
        return;
      }
      const spectator = parsed as SpectatorMessage;
      if (spectator.type === "terrain") {
        this.lastFrame = null;
        this.decoder.reset();
        this.handlers.onTerrain(normalizeTerrain(spectator.terrain as TerrainView));
        return;
      }
      const filled = this.readFrame(spectator as unknown as Record<string, unknown>);
      this.lastFrame = filled;
      this.handlers.onFrame(filled as unknown as Frame);
    };
    socket.onclose = () => {
      if (this.disposed) return;
      this.socket = null;
      if (this.ended) return;
      this.handlers.onStatus("closed");
      if (opened) {
        this.scheduleReconnect();
        return;
      }
      void this.checkBudget().then((spent) => {
        if (!spent) this.scheduleReconnect();
      });
    };
    socket.onerror = () => {
      socket.close();
    };
  }

  private readFrame(message: Record<string, unknown>): Record<string, unknown> {
    const raw = message.frame as Record<string, unknown>;
    if (message.compact === true) {
      const { frame, gaps } = this.decoder.decodeCompact(raw);
      if (gaps.length > 0) this.repair();
      return frame;
    }
    if (message.first === true) return { ...this.decoder.acceptFull(raw), first: true };
    return fillFrameDelta(this.lastFrame, raw);
  }

  private repair(now: number = Date.now()): void {
    if (this.repairing || this.disposed || now - this.lastRepairAt < REPAIR_INTERVAL_MS) return;
    this.repairing = true;
    this.lastRepairAt = now;
    void this.getJson<unknown>("/api/frame")
      .then((body) => {
        if (this.disposed || !isLiveFrame(body)) return;
        this.decoder.adoptCold(body as unknown as Record<string, unknown>);
      })
      .catch(() => undefined)
      .finally(() => {
        this.repairing = false;
      });
  }

  private reportMalformed(): void {
    if (this.warnedMalformed) return;
    this.warnedMalformed = true;
    this.handlers.onError(`${this.baseUrl} sent a message this client cannot read; such messages are skipped.`);
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.ended || this.reconnectTimer !== null) return;
    const delay = reconnectDelay(this.reconnectAttempts);
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.handlers.onStatus("connecting");
      this.openSocket();
    }, delay);
  }
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

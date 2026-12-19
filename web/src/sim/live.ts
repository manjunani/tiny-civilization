import { isLiveCitizenDetail, isLiveFrame, isLiveTerrain, liveChronicle } from "./liveGuard";
import { ACTIVITY_MESSAGE, activityDue, budgetRefusal, budgetSpent, serverNotice, type ServerNotice } from "./liveNotice";
import { normalizeTerrain } from "./normalize";
import type { ChronicleEntry, CitizenDetail, Frame, SpectatorMessage, TerrainView } from "./types";

export interface LiveHandlers {
  onTerrain(terrain: TerrainView): void;
  onFrame(frame: Frame): void;
  onStatus(status: "connecting" | "live" | "closed" | "ended"): void;
  onError(message: string): void;
  onNotice(message: string): void;
}

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 10000;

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

function isSpectatorMessage(value: unknown): value is SpectatorMessage {
  if (typeof value !== "object" || value === null) return false;
  const message = value as { type?: unknown; terrain?: unknown; frame?: unknown };
  if (message.type === "terrain") return isLiveTerrain(message.terrain);
  if (message.type === "frame") return isLiveFrame(message.frame);
  return false;
}

export class LiveConnection {
  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private disposed = false;
  private warnedMalformed = false;
  private ended = false;
  private lastActivitySent: number | null = null;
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
      if (!isSpectatorMessage(parsed)) {
        this.reportMalformed();
        return;
      }
      if (parsed.type === "terrain") this.handlers.onTerrain(normalizeTerrain(parsed.terrain as TerrainView));
      else this.handlers.onFrame(parsed.frame);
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

  private reportMalformed(): void {
    if (this.warnedMalformed) return;
    this.warnedMalformed = true;
    this.handlers.onError(`${this.baseUrl} sent a message this client cannot read; such messages are skipped.`);
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.ended || this.reconnectTimer !== null) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.reconnectAttempts);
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

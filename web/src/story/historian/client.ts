import type { Keyring } from "./keyring";
import {
  ANTHROPIC_COUNT_TOKENS_URL,
  ANTHROPIC_MESSAGES_URL,
  ANTHROPIC_VERSION,
  BROWSER_ACCESS_HEADER,
  HISTORIAN_MODELS,
  SESSION_TOKEN_CAP,
  type HistorianMode,
} from "./models";
import { HISTORIAN_ROLE, RULES_DIGEST, estimateTokens } from "./prompt";

export interface HistorianAsk {
  mode: HistorianMode;
  config: string;
  pack: string;
  question: string;
}

export interface HistorianUsage {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export interface HistorianAnswer {
  text: string;
  model: string;
  usage: HistorianUsage;
  refused: boolean;
  truncated: boolean;
}

export interface MessagesBody {
  model: string;
  max_tokens: number;
  system: { type: "text"; text: string; cache_control?: { type: "ephemeral" } }[];
  messages: { role: "user"; content: { type: "text"; text: string; cache_control?: { type: "ephemeral" } }[] }[];
  output_config: { effort: string };
}

export class HistorianError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "HistorianError";
  }
}

export function buildMessagesBody(ask: HistorianAsk): MessagesBody {
  const model = HISTORIAN_MODELS[ask.mode];
  return {
    model: model.id,
    max_tokens: model.maxTokens,
    system: [
      { type: "text", text: HISTORIAN_ROLE },
      { type: "text", text: RULES_DIGEST },
      { type: "text", text: ask.config, cache_control: { type: "ephemeral" } },
    ],
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: `Context pack:\n\n${ask.pack}`, cache_control: { type: "ephemeral" } },
          { type: "text", text: `Question: ${ask.question.trim()}` },
        ],
      },
    ],
    output_config: { effort: model.effort },
  };
}

export function estimateAsk(ask: HistorianAsk): { input: number; maxOutput: number; total: number } {
  const body = buildMessagesBody(ask);
  const text = body.system.map((block) => block.text).join("\n") + body.messages[0]!.content.map((block) => block.text).join("\n");
  const input = estimateTokens(text);
  return { input, maxOutput: body.max_tokens, total: input + body.max_tokens };
}

export function usageTotal(usage: HistorianUsage): number {
  return usage.input + usage.output + usage.cacheWrite + usage.cacheRead;
}

function readNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function parseUsage(raw: unknown): HistorianUsage {
  const usage = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    input: readNumber(usage.input_tokens),
    output: readNumber(usage.output_tokens),
    cacheWrite: readNumber(usage.cache_creation_input_tokens),
    cacheRead: readNumber(usage.cache_read_input_tokens),
  };
}

function answerText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter((block): block is { type: "text"; text: string } => typeof block === "object" && block !== null && (block as { type?: unknown }).type === "text" && typeof (block as { text?: unknown }).text === "string")
    .map((block) => block.text)
    .join("\n\n")
    .trim();
}

async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown; type?: unknown } };
    const message = typeof body.error?.message === "string" ? body.error.message : null;
    if (message) return message;
  } catch {
    return `HTTP ${response.status}`;
  }
  return `HTTP ${response.status}`;
}

function friendlyStatus(status: number, detail: string): string {
  if (status === 401) return `The API key was refused (401): ${detail}`;
  if (status === 403) return `This key may not use this model (403): ${detail}`;
  if (status === 429) return `Rate limited (429). Wait a moment, then ask again: ${detail}`;
  if (status === 529 || status === 503) return `The API is busy (${status}). Ask again later: ${detail}`;
  return `The API answered ${status}: ${detail}`;
}

export interface HistorianClientOptions {
  keyring: Keyring;
  fetcher?: typeof fetch;
  cap?: number;
}

export class HistorianClient {
  private readonly keyring: Keyring;
  private readonly fetcher: typeof fetch;
  readonly cap: number;
  private used = 0;
  private busy = false;

  constructor(options: HistorianClientOptions) {
    this.keyring = options.keyring;
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.cap = options.cap ?? SESSION_TOKEN_CAP;
  }

  get usedTokens(): number {
    return this.used;
  }

  get inFlight(): boolean {
    return this.busy;
  }

  canAfford(estimate: number): boolean {
    return this.used + estimate <= this.cap;
  }

  private headers(key: string): Record<string, string> {
    return {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": ANTHROPIC_VERSION,
      [BROWSER_ACCESS_HEADER]: "true",
    };
  }

  private async exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (this.busy) throw new HistorianError("One request at a time: wait for the current answer.", null);
    if (!this.keyring.has()) throw new HistorianError("No API key is set. Type one in, then ask again.", null);
    this.busy = true;
    try {
      return await action();
    } finally {
      this.busy = false;
    }
  }

  private async post(url: string, body: unknown): Promise<Response> {
    const init = this.keyring.use((key) => ({ method: "POST", headers: this.headers(key), body: JSON.stringify(body) }));
    try {
      return await this.fetcher(url, init);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new HistorianError(`The request did not reach the API: ${this.keyring.scrub(reason)}`, null);
    }
  }

  countTokens(ask: HistorianAsk): Promise<number> {
    return this.exclusive(() => this.countTokensNow(ask));
  }

  private async countTokensNow(ask: HistorianAsk): Promise<number> {
    const body = buildMessagesBody(ask);
    const response = await this.post(ANTHROPIC_COUNT_TOKENS_URL, { model: body.model, system: body.system, messages: body.messages });
    if (!response.ok) throw new HistorianError(this.keyring.scrub(friendlyStatus(response.status, await errorMessage(response))), response.status);
    const parsed = (await response.json()) as { input_tokens?: unknown };
    return readNumber(parsed.input_tokens);
  }

  ask(ask: HistorianAsk): Promise<HistorianAnswer> {
    return this.exclusive(() => this.askNow(ask));
  }

  private async askNow(ask: HistorianAsk): Promise<HistorianAnswer> {
    if (ask.question.trim().length === 0) throw new HistorianError("Type a question first.", null);
    const estimate = estimateAsk(ask);
    if (!this.canAfford(estimate.total)) {
      throw new HistorianError(
        `This request could use about ${estimate.total.toLocaleString("en-US")} tokens; only ${Math.max(0, this.cap - this.used).toLocaleString("en-US")} remain of this session's ${this.cap.toLocaleString("en-US")}.`,
        null,
      );
    }
    const body = buildMessagesBody(ask);
    const response = await this.post(ANTHROPIC_MESSAGES_URL, body);
    if (!response.ok) throw new HistorianError(this.keyring.scrub(friendlyStatus(response.status, await errorMessage(response))), response.status);
    const parsed = (await response.json()) as { content?: unknown; usage?: unknown; stop_reason?: unknown; model?: unknown };
    const usage = parseUsage(parsed.usage);
    this.used += usageTotal(usage);
    const refused = parsed.stop_reason === "refusal";
    return {
      text: refused ? "" : this.keyring.scrub(answerText(parsed.content)),
      model: typeof parsed.model === "string" ? parsed.model : body.model,
      usage,
      refused,
      truncated: parsed.stop_reason === "max_tokens",
    };
  }
}

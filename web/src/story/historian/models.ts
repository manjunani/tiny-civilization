export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_COUNT_TOKENS_URL = "https://api.anthropic.com/v1/messages/count_tokens";
export const ANTHROPIC_VERSION = "2026-10-21";
export const BROWSER_ACCESS_HEADER = "anthropic-dangerous-direct-browser-access";

export const SESSION_TOKEN_CAP = 300_000;

export type HistorianMode = "question" | "deep";

export interface HistorianModel {
  id: string;
  label: string;
  maxTokens: number;
  effort: "low" | "medium" | "high";
  inputPerMillion: number;
  outputPerMillion: number;
}

export const HISTORIAN_MODELS: Readonly<Record<HistorianMode, HistorianModel>> = {
  question: { id: "claude-haiku-5-5", label: "Haiku 5.5", maxTokens: 2000, effort: "low", inputPerMillion: 0.1, outputPerMillion: 0.5 },
  deep: { id: "claude-sonnet-5-5", label: "Sonnet 5.5", maxTokens: 8000, effort: "medium", inputPerMillion: 2, outputPerMillion: 10 },
};

export function dollarsFor(model: HistorianModel, inputTokens: number, outputTokens: number): number {
  return (inputTokens * model.inputPerMillion + outputTokens * model.outputPerMillion) / 1_000_000;
}

export const BUDGET_REACHED = "daily bandwidth budget reached, back tomorrow (UTC)";
export const ACTIVITY_MESSAGE = JSON.stringify({ type: "active" });
export const ACTIVITY_INTERVAL_MS = 60_000;

const MAX_REASON_LENGTH = 32;
const MAX_MESSAGE_LENGTH = 200;

export interface ServerNotice {
  reason: string;
  message: string;
}

function readable(message: string): string {
  const clipped = message.trim().slice(0, MAX_MESSAGE_LENGTH);
  return clipped.length === 0 ? clipped : clipped.charAt(0).toUpperCase() + clipped.slice(1);
}

export function serverNotice(value: unknown): ServerNotice | null {
  if (typeof value !== "object" || value === null) return null;
  const notice = value as { type?: unknown; reason?: unknown; message?: unknown };
  if (notice.type !== "notice" || typeof notice.reason !== "string" || typeof notice.message !== "string") return null;
  const message = readable(notice.message);
  if (message.length === 0) return null;
  return { reason: notice.reason.slice(0, MAX_REASON_LENGTH), message };
}

export function budgetRefusal(status: number, body: unknown): ServerNotice | null {
  if (status !== 503 || typeof body !== "object" || body === null) return null;
  const refusal = body as { reason?: unknown; error?: unknown };
  if (refusal.reason !== "budget") return null;
  const message = readable(typeof refusal.error === "string" ? refusal.error : BUDGET_REACHED);
  return { reason: "budget", message: message.length > 0 ? message : readable(BUDGET_REACHED) };
}

export function budgetSpent(health: unknown): ServerNotice | null {
  if (typeof health !== "object" || health === null) return null;
  const egress = (health as { egress?: unknown }).egress;
  if (typeof egress !== "object" || egress === null) return null;
  return (egress as { level?: unknown }).level === "exhausted" ? { reason: "budget", message: readable(BUDGET_REACHED) } : null;
}

export function activityDue(lastSentAt: number | null, now: number): boolean {
  return lastSentAt === null || now - lastSentAt >= ACTIVITY_INTERVAL_MS;
}

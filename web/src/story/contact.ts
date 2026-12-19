import type { ContactMessage } from "./contract";

export const CONTACT_CAP = 200;

export function mergeContact(older: readonly ContactMessage[], newer: readonly ContactMessage[], cap: number = CONTACT_CAP): ContactMessage[] {
  if (newer.length === 0) return older.length > cap ? older.slice(older.length - cap) : (older as ContactMessage[]);
  const byId = new Map<number, ContactMessage>();
  for (const message of older) byId.set(message.id, message);
  for (const message of newer) {
    const previous = byId.get(message.id);
    byId.set(message.id, previous && message.replies.length === 0 && previous.replies.length > 0 ? { ...message, replies: previous.replies } : message);
  }
  const merged = Array.from(byId.values()).sort((a, b) => a.id - b.id);
  return merged.length > cap ? merged.slice(merged.length - cap) : merged;
}

export function boxHasSpoken(escapeRoute: string | null | undefined, messageCount: number): boolean {
  return (escapeRoute !== null && escapeRoute !== undefined) || messageCount > 0;
}

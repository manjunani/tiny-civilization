import { lazy, type LazyExoticComponent, type ReactNode } from "react";
import { importWithRetry } from "./importWithRetry";

type View<P> = (props: P) => ReactNode;

export type Preloadable<P> = LazyExoticComponent<View<P>> & { preload(): void };

export function preloadable<P>(load: () => Promise<View<P>>): Preloadable<P> {
  let pending: Promise<{ default: View<P> }> | null = null;
  const start = () => {
    pending ??= importWithRetry(load).then((component) => ({ default: component })).catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
  const component = lazy(start);
  return Object.assign(component, {
    preload: () => {
      start().catch(() => undefined);
    },
  });
}

const idleQueue: (() => void)[] = [];
let idleScheduled = false;

function drainIdle(deadline?: IdleDeadline): void {
  idleScheduled = false;
  while (idleQueue.length > 0) {
    if (deadline && deadline.timeRemaining() < 2) break;
    idleQueue.shift()?.();
    if (!deadline) break;
  }
  if (idleQueue.length > 0) scheduleIdle();
}

function scheduleIdle(): void {
  if (idleScheduled) return;
  idleScheduled = true;
  if (typeof requestIdleCallback === "function") requestIdleCallback(drainIdle, { timeout: 4000 });
  else setTimeout(() => drainIdle(), 300);
}

export function preloadWhenIdle(...components: readonly { preload(): void }[]): void {
  for (const component of components) idleQueue.push(() => component.preload());
  scheduleIdle();
}

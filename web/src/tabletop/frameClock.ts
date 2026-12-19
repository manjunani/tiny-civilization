export const MIN_FRAME_INTERVAL_MS = 40;
export const MAX_FRAME_INTERVAL_MS = 600;
export const DEFAULT_FRAME_INTERVAL_MS = 100;

export class FrameClock {
  private lastAt: number | null = null;
  private interval = DEFAULT_FRAME_INTERVAL_MS;

  arrived(now: number): void {
    if (this.lastAt !== null) {
      const gap = Math.min(MAX_FRAME_INTERVAL_MS, Math.max(MIN_FRAME_INTERVAL_MS, now - this.lastAt));
      this.interval = this.interval * 0.7 + gap * 0.3;
    }
    this.lastAt = now;
  }

  blend(now: number): number {
    if (this.lastAt === null) return 1;
    return Math.min(1, Math.max(0, (now - this.lastAt) / this.interval));
  }

  expectedInterval(): number {
    return this.interval;
  }

  reset(): void {
    this.lastAt = null;
    this.interval = DEFAULT_FRAME_INTERVAL_MS;
  }
}

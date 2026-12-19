import { DIAL_SWEEP_DEGREES, detentAngle, detentAtAngle, wrapDegrees } from "./dialDetents";

export const DIAL_OVERTRAVEL_DEGREES = 12;
export const CONFIRM_WINDOW_MS = 5000;

export interface DialStep {
  index: number;
  crossed: number;
}

export class DialGesture {
  private active = false;
  private angle = 0;
  private lastPointer = 0;
  private index = 0;

  constructor(
    private count: number,
    private readonly sweep: number = DIAL_SWEEP_DEGREES,
  ) {}

  get grabbing(): boolean {
    return this.active;
  }

  get currentIndex(): number {
    return this.index;
  }

  get currentAngle(): number {
    return this.angle;
  }

  setCount(count: number): void {
    this.count = Math.max(1, Math.floor(count));
    this.index = Math.min(this.index, this.count - 1);
  }

  grab(pointerDegrees: number, currentIndex: number): void {
    this.active = true;
    this.index = Math.min(this.count - 1, Math.max(0, currentIndex));
    this.angle = detentAngle(this.index, this.count, this.sweep);
    this.lastPointer = pointerDegrees;
  }

  move(pointerDegrees: number): DialStep | null {
    if (!this.active || !Number.isFinite(pointerDegrees)) return null;
    const delta = wrapDegrees(pointerDegrees - this.lastPointer);
    this.lastPointer = pointerDegrees;
    const limit = this.sweep / 2 + DIAL_OVERTRAVEL_DEGREES;
    this.angle = Math.min(limit, Math.max(-limit, this.angle + delta));
    const next = detentAtAngle(this.angle, this.count, this.sweep);
    if (next === this.index) return null;
    const crossed = Math.abs(next - this.index);
    this.index = next;
    return { index: next, crossed };
  }

  release(): number | null {
    if (!this.active) return null;
    this.active = false;
    this.angle = detentAngle(this.index, this.count, this.sweep);
    return this.index;
  }

  sync(index: number): void {
    if (this.active) return;
    this.index = Math.min(this.count - 1, Math.max(0, index));
    this.angle = detentAngle(this.index, this.count, this.sweep);
  }
}

export class DetentConfirm {
  private armed: { index: number; at: number } | null = null;

  constructor(private readonly windowMs: number = CONFIRM_WINDOW_MS) {}

  arm(index: number, now: number): void {
    this.armed = { index, at: now };
  }

  pending(now: number): number | null {
    if (!this.armed) return null;
    if (now - this.armed.at > this.windowMs) {
      this.armed = null;
      return null;
    }
    return this.armed.index;
  }

  confirm(index: number, now: number): boolean {
    const pending = this.pending(now);
    this.armed = null;
    return pending === index;
  }

  cancel(): void {
    this.armed = null;
  }
}

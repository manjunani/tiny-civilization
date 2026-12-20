export const PLAYBACK_SPEEDS = [0.5, 1, 2, 4] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const DEFAULT_TICK_RATE = 4;
export const MAX_BUFFERED_FRAMES = 240;
export const MAX_LAG_SECONDS = 180;
const RATE_SMOOTHING = 0.2;
const MIN_RATE = 0.05;
const MAX_RATE = 2000;

export interface Ticked {
  tick: number;
}

export function isPlaybackSpeed(value: number): value is PlaybackSpeed {
  return (PLAYBACK_SPEEDS as readonly number[]).includes(value);
}

export function estimateTickRate(previous: number, deltaTicks: number, deltaMs: number): number {
  if (!(deltaMs > 0) || !(deltaTicks > 0) || !Number.isFinite(deltaTicks)) return previous;
  const sample = Math.min(MAX_RATE, Math.max(MIN_RATE, (deltaTicks * 1000) / deltaMs));
  return previous > 0 ? previous + (sample - previous) * RATE_SMOOTHING : sample;
}

export function advancePlayhead(playhead: number, liveEdge: number, elapsedMs: number, speed: number, ticksPerSecond: number): number {
  if (!(elapsedMs > 0) || !(speed > 0) || !(ticksPerSecond > 0)) return Math.min(playhead, liveEdge);
  const next = playhead + (elapsedMs / 1000) * ticksPerSecond * speed;
  return Math.min(liveEdge, next);
}

export function clampLag(playhead: number, liveEdge: number, ticksPerSecond: number, maxLagSeconds: number = MAX_LAG_SECONDS): number {
  const maxLagTicks = Math.max(1, ticksPerSecond) * maxLagSeconds;
  return Math.max(playhead, liveEdge - maxLagTicks);
}

export function secondsBehind(playhead: number, liveEdge: number, ticksPerSecond: number): number {
  if (!(ticksPerSecond > 0)) return 0;
  return Math.max(0, (liveEdge - playhead) / ticksPerSecond);
}

export class PlaybackBuffer<T extends Ticked> {
  private frames: T[] = [];
  private playhead: number | null = null;
  private liveEdge = 0;
  private rate = DEFAULT_TICK_RATE;
  private lastArrival: { tick: number; at: number } | null = null;
  private lastTakeAt: number | null = null;
  private atLive = true;
  speed: PlaybackSpeed = 1;

  constructor(
    private readonly merge: (older: T, newer: T) => T,
    private readonly maxFrames: number = MAX_BUFFERED_FRAMES,
  ) {}

  get ticksPerSecond(): number {
    return this.rate;
  }

  get size(): number {
    return this.frames.length;
  }

  reset(): void {
    this.frames = [];
    this.playhead = null;
    this.liveEdge = 0;
    this.lastArrival = null;
    this.lastTakeAt = null;
    this.atLive = true;
  }

  setSpeed(speed: PlaybackSpeed): void {
    this.speed = speed;
    if (speed < 1) this.atLive = false;
  }

  push(frame: T, now: number): void {
    const last = this.frames[this.frames.length - 1];
    if (last && frame.tick < last.tick) {
      this.reset();
    }
    if (this.lastArrival && frame.tick > this.lastArrival.tick) {
      this.rate = estimateTickRate(this.rate, frame.tick - this.lastArrival.tick, now - this.lastArrival.at);
    }
    this.lastArrival = { tick: frame.tick, at: now };
    this.liveEdge = Math.max(this.liveEdge, frame.tick);
    this.frames.push(frame);
    while (this.frames.length > this.maxFrames) {
      const [oldest, next, ...rest] = this.frames as [T, T, ...T[]];
      this.frames = [this.merge(oldest, next), ...rest];
    }
  }

  behind(): number {
    if (this.playhead === null) return 0;
    return secondsBehind(this.playhead, this.liveEdge, this.rate);
  }

  take(now: number): T | null {
    if (this.frames.length === 0) {
      this.lastTakeAt = now;
      return null;
    }
    if (this.playhead === null) {
      this.playhead = this.speed >= 1 ? this.liveEdge : (this.frames[0] as T).tick;
    } else if (this.atLive && this.speed >= 1) {
      this.playhead = this.liveEdge;
    } else {
      const elapsed = this.lastTakeAt === null ? 0 : now - this.lastTakeAt;
      this.playhead = clampLag(advancePlayhead(this.playhead, this.liveEdge, elapsed, this.speed, this.rate), this.liveEdge, this.rate);
      if (this.playhead >= this.liveEdge && this.speed >= 1) this.atLive = true;
    }
    this.lastTakeAt = now;
    let released: T | null = null;
    while (this.frames.length > 0 && (this.frames[0] as T).tick <= this.playhead) {
      const frame = this.frames.shift() as T;
      released = released === null ? frame : this.merge(released, frame);
    }
    return released;
  }
}

import type { Frame } from "../sim/types";
import { cosmosFrameBuffers, starTableBuffers } from "./codec";
import { DEFAULT_EONS_SPEED, EONS_SPEEDS, type CosmosMainToWorker, type CosmosWorkerToMain, type EonsSpeed } from "./contract";
import type { CosmosSource } from "./source";

export type CosmosPost = (message: CosmosWorkerToMain, transfer?: Transferable[]) => void;

export const EARTH_SNAPSHOT_MS = 1000;
export const EONS_SNAPSHOT_MS = 100;
export const EONS_MAX_CARRY_SECONDS = 0.25;
export const EONS_MAX_TURNS_PER_LOOP = 64;

export function eonsSpeedOf(value: number): EonsSpeed {
  return (EONS_SPEEDS as readonly number[]).includes(value) ? (value as EonsSpeed) : DEFAULT_EONS_SPEED;
}

export class CosmosRunner {
  private turnsPerSecond: EonsSpeed = DEFAULT_EONS_SPEED;
  private carry = 0;
  private lastSnapshotAt = Number.NEGATIVE_INFINITY;
  private enteredPosted = false;
  eons = false;

  constructor(
    readonly source: CosmosSource,
    private readonly post: CosmosPost,
    private readonly seed: number,
  ) {}

  get preview(): boolean {
    return this.source.preview;
  }

  decorate(frame: Frame): Frame {
    return this.source.decorateFrame(frame);
  }

  handle(message: CosmosMainToWorker, now: number): string | null {
    switch (message.type) {
      case "cosmos":
        this.publish(now);
        return null;
      case "cosmosStatic":
        if (message.kind === "bodies") this.post({ type: "cosmosBodies", bodies: this.source.bodies(), preview: this.preview });
        else {
          const stars = this.source.stars();
          this.post({ type: "cosmosStars", stars, preview: this.preview }, starTableBuffers(stars));
        }
        return null;
      case "enterEons":
        return this.enter(now);
      case "eonsSpeed":
        this.turnsPerSecond = eonsSpeedOf(message.turnsPerSecond);
        this.carry = 0;
        return null;
      case "universeSummary": {
        const summary = this.source.universeSummary();
        this.post({ type: "universeSummary", summary: this.preview ? { ...summary, seed: this.seed } : summary, preview: this.preview });
        return null;
      }
    }
  }

  private enter(now: number): string | null {
    if (this.eons) return "Eons has already begun.";
    const failure = this.source.enterEons();
    if (failure !== null) return failure;
    this.publish(now);
    if (!this.eons) {
      this.eons = true;
      this.announce();
    }
    return null;
  }

  private announce(): void {
    if (this.enteredPosted) return;
    this.enteredPosted = true;
    this.post({ type: "eonsEntered", turn: 0 });
  }

  publish(now: number): void {
    this.lastSnapshotAt = now;
    const cosmos = this.source.cosmos();
    this.post({ type: "cosmos", cosmos, preview: this.preview });
    if (cosmos.phase === "Eons" && !this.eons) {
      this.eons = true;
      this.announce();
    }
    if (cosmos.galaxy || cosmos.tier >= 3) {
      const frame = this.source.frame();
      if (frame) this.post({ type: "cosmosFrame", frame }, cosmosFrameBuffers(frame));
    }
  }

  earthTick(now: number): void {
    if (now - this.lastSnapshotAt >= EARTH_SNAPSHOT_MS) this.publish(now);
  }

  stepTurns(turns: number, now: number): void {
    this.source.step(Math.max(1, Math.floor(turns)));
    this.publish(now);
  }

  eonsLoop(elapsedMs: number, now: number): void {
    this.carry = Math.min(this.carry + (elapsedMs * this.turnsPerSecond) / 1000, this.turnsPerSecond * EONS_MAX_CARRY_SECONDS + 1);
    const due = Math.min(Math.floor(this.carry), EONS_MAX_TURNS_PER_LOOP);
    if (due > 0) {
      this.carry -= due;
      this.source.step(due);
    }
    if (now - this.lastSnapshotAt >= EONS_SNAPSHOT_MS) this.publish(now);
  }
}

export const FRAME_BUDGET_MS = 13;
export const OVER_BUDGET_FRAMES = 30;
export const MAX_DRAW_CALLS = 60;
export const MAX_TRIANGLES = 150_000;
export const LOWERED_SCALE = 0.8;

export type BudgetStep = "lowerScale" | "dropNear";

export interface BudgetState {
  scale: number;
  nearAllowed: boolean;
}

export class BudgetGuard {
  private streak = 0;
  private stepIndex = 0;
  private current: BudgetState = { scale: 1, nearAllowed: true };

  constructor(
    private readonly steps: readonly BudgetStep[] = ["lowerScale", "dropNear"],
    private readonly limitMs: number = FRAME_BUDGET_MS,
    private readonly frames: number = OVER_BUDGET_FRAMES,
  ) {}

  get state(): BudgetState {
    return this.current;
  }

  get exhausted(): boolean {
    return this.stepIndex >= this.steps.length;
  }

  sample(frameMs: number): BudgetStep | null {
    if (!Number.isFinite(frameMs)) return null;
    if (frameMs <= this.limitMs) {
      this.streak = 0;
      return null;
    }
    this.streak += 1;
    if (this.streak < this.frames || this.exhausted) return null;
    this.streak = 0;
    const step = this.steps[this.stepIndex] as BudgetStep;
    this.stepIndex += 1;
    this.current = step === "lowerScale" ? { ...this.current, scale: LOWERED_SCALE } : { ...this.current, nearAllowed: false };
    return step;
  }

  reset(): void {
    this.streak = 0;
    this.stepIndex = 0;
    this.current = { scale: 1, nearAllowed: true };
  }
}

export interface RenderInfo {
  calls: number;
  triangles: number;
}

export function withinBudget(info: RenderInfo): boolean {
  return info.calls <= MAX_DRAW_CALLS && info.triangles <= MAX_TRIANGLES;
}

import type { GuideStep } from "../store";

export type CoachMark = Exclude<GuideStep, "origin">;

export const COACH_MARKS: readonly CoachMark[] = ["click", "ladder", "speed"];
export const MAX_COACH_MARKS = 3;

export function nextCoachMark(after: GuideStep | null, done: ReadonlySet<CoachMark>): CoachMark | null {
  const start = after === null || after === "origin" ? 0 : COACH_MARKS.indexOf(after) + 1;
  if (start < 0) return null;
  for (let index = start; index < Math.min(COACH_MARKS.length, MAX_COACH_MARKS); index += 1) {
    const mark = COACH_MARKS[index] as CoachMark;
    if (!done.has(mark)) return mark;
  }
  return null;
}

export function firstCoachStep(done: ReadonlySet<CoachMark>, needsOrigin: boolean): GuideStep | null {
  if (nextCoachMark(null, done) === null) return null;
  return needsOrigin ? "origin" : nextCoachMark(null, done);
}

export function withDone(done: readonly CoachMark[], mark: CoachMark): CoachMark[] {
  return done.includes(mark) ? (done as CoachMark[]) : [...done, mark];
}

export function coachText(mark: GuideStep, nextRung: { name: string; need: string } | null): string {
  switch (mark) {
    case "origin":
      return "This is where they begin.";
    case "click":
      return "Click anyone to see their life.";
    case "ladder":
      return `This ladder is their way out.${nextRung ? ` Next: ${nextRung.name}. ${nextRung.need}` : ""}`;
    case "speed":
      return "Time moves at your pace. Try Years or Ages to watch eras pass.";
  }
}

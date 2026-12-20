import type { Building, Council, Frame, Institution, InstitutionKind, Settlement, Writing } from "../sim/types";

export interface InstitutionMark {
  id: number;
  kind: InstitutionKind;
  name: string;
  x: number;
  y: number;
}

export interface PointMark {
  x: number;
  y: number;
}

export interface SagaMarks {
  institutions: InstitutionMark[];
  councils: PointMark[];
  quills: PointMark[];
  capsule: (PointMark & { found: boolean }) | null;
}

type SagaFrame = Pick<Frame, "buildings" | "settlements" | "institutions" | "councils" | "writings" | "capsule">;

function buildingOf(institution: Institution, buildings: readonly Building[]): Building | null {
  return buildings.find((building) => building.id === institution.building && building.kind === "Institution") ?? null;
}

export function institutionMarks(institutions: readonly Institution[], buildings: readonly Building[]): InstitutionMark[] {
  return institutions.map((institution) => {
    const building = buildingOf(institution, buildings);
    return { id: institution.id, kind: institution.kind, name: institution.name, x: building?.x ?? institution.x, y: building?.y ?? institution.y };
  });
}

export function councilMarks(councils: readonly Council[], settlements: readonly Settlement[]): PointMark[] {
  const marks: PointMark[] = [];
  for (const council of councils) {
    const settlement = settlements.find((entry) => entry.id === council.settlement);
    if (settlement) marks.push({ x: settlement.x, y: settlement.y });
  }
  return marks;
}

export function quillMarks(writings: readonly Writing[], settlements: readonly Settlement[]): PointMark[] {
  const seen = new Set<number>();
  const marks: PointMark[] = [];
  for (const writing of writings) {
    if (writing.kind !== "Diary" || writing.place === null || seen.has(writing.place)) continue;
    const settlement = settlements.find((entry) => entry.id === writing.place);
    if (!settlement) continue;
    seen.add(writing.place);
    marks.push({ x: settlement.x, y: settlement.y });
  }
  return marks;
}

export function sagaMarks(frame: SagaFrame): SagaMarks {
  const capsule = frame.capsule ?? null;
  return {
    institutions: institutionMarks(frame.institutions ?? [], frame.buildings),
    councils: councilMarks(frame.councils ?? [], frame.settlements),
    quills: quillMarks(frame.writings ?? [], frame.settlements),
    capsule: capsule ? { x: capsule.x, y: capsule.y, found: capsule.found } : null,
  };
}

export function sagaSignature(marks: SagaMarks): string {
  let signature = `${marks.institutions.length}|${marks.councils.length}|${marks.quills.length}`;
  for (const mark of marks.institutions) signature += `|i${mark.id}:${mark.kind}:${mark.x}:${mark.y}:${mark.name}`;
  for (const mark of marks.councils) signature += `|c${mark.x}:${mark.y}`;
  for (const mark of marks.quills) signature += `|q${mark.x}:${mark.y}`;
  if (marks.capsule) signature += `|k${marks.capsule.x}:${marks.capsule.y}:${marks.capsule.found ? 1 : 0}`;
  return signature;
}

export function letterPlaces(writings: readonly Writing[]): ReadonlySet<number> {
  const places = new Set<number>();
  for (const writing of writings) if (writing.kind === "Letter" && !writing.delivered && writing.place !== null) places.add(writing.place);
  return places;
}

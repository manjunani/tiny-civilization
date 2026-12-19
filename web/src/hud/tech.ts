import { ERAS, type Era, type Technology } from "../sim/types";

export const ERA_TECHNOLOGIES: Record<Era, Technology[]> = {
  Stone: ["Tools"],
  Agrarian: ["Agriculture", "Pottery", "Sailing", "Masonry"],
  Bronze: ["Writing", "Trade", "Medicine", "Bronze"],
  Classical: ["Mathematics", "Printing", "Engineering"],
  Industrial: ["Electricity", "Radio"],
  Information: ["Computing", "Internet"],
};

export function eraIndex(era: string | undefined): number {
  if (!era) return 0;
  const index = ERAS.findIndex((name) => era === name || era.startsWith(name));
  return index < 0 ? 0 : index;
}

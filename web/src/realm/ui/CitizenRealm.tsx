import { useMemo } from "react";
import type { CitizenDetail, Religion, Settlement } from "../../sim/types";
import { useCivStore } from "../../store";
import { capitalize, CRAFT_WORDS, craftsOfCitizen, epicsOf, religionById } from "../queries";
import "../realm.css";

const NO_SETTLEMENTS: Settlement[] = [];
const NO_RELIGIONS: Religion[] = [];

const ROLE_LINES: Readonly<Record<string, string>> = {
  Priest: "Keeps the rites and reads the omens.",
  Merchant: "Carries goods along the caravan paths and counts the coin.",
  Bard: "Sings what the town knows, so it is not forgotten.",
  Herder: "Follows the herd between the summer and winter pastures.",
};

export function CitizenRealm({ detail }: { detail: CitizenDetail }) {
  const settlements = useCivStore((state) => state.frame?.settlements ?? NO_SETTLEMENTS);
  const religions = useCivStore((state) => state.frame?.religions ?? NO_RELIGIONS);
  const sick = useCivStore((state) => state.frame?.citizens.find((citizen) => citizen.id === detail.id)?.sick === true);
  const crafts = useMemo(() => craftsOfCitizen(settlements, detail.id), [settlements, detail.id]);
  const home = settlements.find((entry) => entry.id === detail.settlement) ?? null;
  const religion = religionById(religions, home?.religion);
  const founded = religions.filter((entry) => entry.founder === detail.id);
  const epics = useMemo(() => (detail.occupation === "Bard" ? epicsOf(settlements, detail.settlement) : []), [detail.occupation, settlements, detail.settlement]);
  const role = ROLE_LINES[detail.occupation] ?? null;
  if (!religion && crafts.length === 0 && founded.length === 0 && epics.length === 0 && !role && !sick && !detail.infected) return null;
  return (
    <>
      <h3 className="drawer__section">Faith and craft</h3>
      {role && <p className="hint">{role}</p>}
      {(sick || detail.infected) && (
        <p className="lore-taboo realm-quarantine" role="note">
          <strong>Sick.</strong> Fevered or carrying a sickness; others keep their distance.
        </p>
      )}
      {religion && (
        <p className="hint">
          {home?.name ?? "Their town"} follows {religion.name}, the faith of {religion.deity}.
          {founded.some((entry) => entry.id === religion.id) ? " They were the first to call on it." : ""}
        </p>
      )}
      {founded
        .filter((entry) => entry.id !== religion?.id)
        .map((entry) => (
          <p key={entry.id} className="hint">
            First to call on {entry.deity}, in {entry.origin_name || "an old town"}, Year {entry.founded_year}.
          </p>
        ))}
      {crafts.length > 0 && (
        <ul className="lore-list">
          {crafts.map(({ settlement, craft, inventor, lastKeeper }) => (
            <li key={`${settlement.id}-${craft.craft}`} className="lore-item">
              <div className="lore-item__head">
                <span className="lore-item__name">{capitalize(CRAFT_WORDS[craft.craft])}</span>
                <span className="lore-item__meta">{inventor ? "inventor" : "keeper"}</span>
              </div>
              <p className="lore-item__text">
                {inventor ? `Worked it out in ${settlement.name}, Year ${craft.since_year}.` : `Keeps it for ${settlement.name}.`}
                {lastKeeper ? " The last who knows it: if they die untaught, it is lost." : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {epics.length > 0 && <p className="hint">Sings the epics of {epics.join(", ")}.</p>}
    </>
  );
}

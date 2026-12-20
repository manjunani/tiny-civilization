import { NetCeremonyMoment } from "./NetCeremony";
import { SkyPoll } from "./SkyPoll";

export function SagaLiveDock() {
  return (
    <div className="saga-dock">
      <SkyPoll />
      <NetCeremonyMoment />
    </div>
  );
}

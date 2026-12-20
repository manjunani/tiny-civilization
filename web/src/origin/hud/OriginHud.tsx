import { Minimap } from "../../hud/Minimap";
import { SealStatus, TopLeft } from "../../hud/TopCorners";
import { Icon } from "../../ui/Icon";
import { useCivStore } from "../../store";
import "../origin.css";
import { useOrigin } from "./hooks";
import { MilestonesRail } from "./MilestonesRail";
import { OriginBottomBar } from "./OriginBottomBar";
import { OriginDrawer } from "./OriginDrawer";
import { OriginPacing } from "./OriginPacing";
import { OriginTimePill, PreviewBadge } from "./OriginTimePill";
import { TreeOfLife } from "./TreeOfLife";

function OriginTopRight() {
  const open = useOrigin((origin) => origin.panel === "box");
  const seal = useCivStore((state) => state.seal.status);
  return (
    <div className="top-right">
      <div className="top-right__row">
        <span className="era-chip glass origin-mode-chip" title="Only physics is fixed. No species, behaviour or milestone is scripted.">
          <span className="era-chip__label">Mode</span>
          <span className="era-chip__name">Origin</span>
        </span>
        <button
          type="button"
          className={`box-chip glass ${seal === "open" ? "box-chip--bad" : ""}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => useCivStore.getState().toggleOriginPanel("box")}
          title="The sealed box"
        >
          <Icon name={seal === "open" ? "warning" : "shield"} size={15} />
          <span>Box</span>
        </button>
      </div>
      {open && (
        <div className="hud-popover hud-popover--box glass" role="dialog" aria-label="The box">
          <SealStatus />
        </div>
      )}
    </div>
  );
}

export function OriginHud() {
  const drawerOpen = useOrigin((origin) => origin.drawer !== null);
  return (
    <div className="hud origin-hud" data-drawer={drawerOpen}>
      <TopLeft />
      <div className="top-center origin-top-center">
        <OriginTimePill />
        <PreviewBadge />
        <OriginPacing />
      </div>
      <OriginTopRight />
      <div className="left-rail">
        <MilestonesRail />
      </div>
      <OriginDrawer />
      <TreeOfLife />
      <OriginBottomBar />
      <div className="minimap-dock">
        <Minimap />
      </div>
    </div>
  );
}

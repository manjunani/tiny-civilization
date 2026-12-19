import { useCallback, useEffect, useRef } from "react";
import { eventFocus } from "../map/geo";
import { mapApi } from "../map/mapApi";
import { sim } from "../sim/controller";
import { TOAST_MS, spokenText } from "../sim/eventTiers";
import type { CivEvent } from "../sim/types";
import { useCivStore, type Toast } from "../store";
import { splitWords } from "../ui/format";
import { Icon, type IconName } from "../ui/Icon";
import { drawerFocusOffset, laneView, remainingAfterPause } from "./lane";

const NOTICE_LIFETIME_MS = 6000;
const CALM_NOTICE_LIFETIME_MS = 20000;

function toastIcon(event: CivEvent): IconName {
  switch (event.kind) {
    case "SettlementFounded":
      return "flag";
    case "LeaderChosen":
      return "person";
    case "Raid":
      return "warning";
    case "Discovery":
      return "tree";
    case "AgentSaid":
      return "speech";
    case "Enlightenment":
      return "globe";
    default:
      return "info";
  }
}

function toastTitle(event: CivEvent): string {
  switch (event.kind) {
    case "SettlementFounded":
      return "New settlement";
    case "LeaderChosen":
      return "New leader";
    case "Discovery":
      return "Discovery";
    case "AgentSaid":
      return "An agent speaks";
    case "Enlightenment":
      return "The Net answers";
    default:
      return splitWords(event.kind);
  }
}

export function goToEvent(event: CivEvent): void {
  const state = useCivStore.getState();
  const focus = eventFocus(event, state.frame, state.terrain);
  const citizen = event.citizens[0];
  const selects = citizen !== undefined && state.frame?.citizens.some((entry) => entry.id === citizen) === true;
  state.setFollowing(false);
  const drawerOpen = selects || state.selectedId !== null || state.selectedSettlement !== null;
  state.focusOn(focus.x, focus.y, true, drawerFocusOffset(mapApi.viewSize(), drawerOpen));
  if (selects && citizen !== undefined) sim.select(citizen);
}

function usePausableTimer(durationMs: number, onDone: () => void): { pause: () => void; resume: () => void } {
  const done = useRef(onDone);
  done.current = onDone;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remaining = useRef(durationMs);
  const startedAt = useRef(0);
  const start = useCallback(() => {
    if (timer.current !== null) return;
    startedAt.current = performance.now();
    timer.current = setTimeout(() => {
      timer.current = null;
      done.current();
    }, remaining.current);
  }, []);
  const pause = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    remaining.current = remainingAfterPause(remaining.current, startedAt.current, performance.now());
  }, []);
  useEffect(() => {
    start();
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [start]);
  return { pause, resume: start };
}

function useEventText(event: CivEvent): string {
  const text = useCivStore((state) => state.events.find((entry) => entry.id === event.id)?.text ?? event.text);
  return event.kind === "AgentSaid" ? `“${spokenText({ ...event, text })}”` : text;
}

function ToastItem({ toast }: { toast: Toast }) {
  const dismiss = useCivStore((state) => state.dismissToast);
  const shown = useEventText(toast.event);
  const timer = usePausableTimer(TOAST_MS, () => dismiss(toast.id));
  return (
    <li
      className={`toast toast--${toast.event.kind === "Raid" ? "bad" : "info"}`}
      onPointerEnter={timer.pause}
      onPointerLeave={timer.resume}
      onFocus={timer.pause}
      onBlur={timer.resume}
    >
      <span className="toast__icon">
        <Icon name={toastIcon(toast.event)} size={16} />
      </span>
      <div className="toast__body">
        <span className="toast__title">{toastTitle(toast.event)}</span>
        <span className="toast__text">{shown}</span>
      </div>
      <button
        type="button"
        className="hud-btn hud-btn--small"
        onClick={() => {
          goToEvent(toast.event);
          dismiss(toast.id);
        }}
      >
        Go
      </button>
      <button type="button" className="hud-icon-btn" onClick={() => dismiss(toast.id)}>
        <Icon name="close" size={12} />
        <span className="visually-hidden">Dismiss</span>
      </button>
    </li>
  );
}

function Ticker({ toast }: { toast: Toast }) {
  const dismiss = useCivStore((state) => state.dismissToast);
  const shown = useEventText(toast.event);
  const timer = usePausableTimer(TOAST_MS, () => dismiss(toast.id));
  return (
    <li className="ticker" onPointerEnter={timer.pause} onPointerLeave={timer.resume} onFocus={timer.pause} onBlur={timer.resume}>
      <span className="ticker__icon">
        <Icon name={toastIcon(toast.event)} size={14} />
      </span>
      <span className="ticker__text">
        <strong>{toastTitle(toast.event)}:</strong> {shown}
      </span>
      <button
        type="button"
        className="hud-btn hud-btn--small"
        onClick={() => {
          goToEvent(toast.event);
          dismiss(toast.id);
        }}
      >
        Go
      </button>
    </li>
  );
}

function NoticeList() {
  const notices = useCivStore((state) => state.notices);
  const dismiss = useCivStore((state) => state.dismissNotice);
  useEffect(() => {
    const oldest = notices[0];
    if (!oldest) return;
    const timer = setTimeout(() => dismiss(oldest.id), oldest.tone === "calm" ? CALM_NOTICE_LIFETIME_MS : NOTICE_LIFETIME_MS);
    return () => clearTimeout(timer);
  }, [notices, dismiss]);
  return (
    <>
      {notices.map((notice) => (
        <li
          key={`notice-${notice.id}`}
          className={notice.tone === "calm" ? "toast toast--calm" : "toast toast--notice"}
          role={notice.tone === "calm" ? "status" : "alert"}
        >
          <span className="toast__icon">
            <Icon name={notice.tone === "calm" ? "info" : "warning"} size={16} />
          </span>
          <div className="toast__body">
            <span className="toast__text">{notice.message}</span>
          </div>
          <button type="button" className="hud-icon-btn" onClick={() => dismiss(notice.id)}>
            <Icon name="close" size={12} />
            <span className="visually-hidden">Dismiss</span>
          </button>
        </li>
      ))}
    </>
  );
}

export function Toasts() {
  const toasts = useCivStore((state) => state.toasts);
  const bannerShowing = useCivStore((state) => state.banners.length > 0);
  const speed = useCivStore((state) => state.speed);
  const playing = useCivStore((state) => state.playing && state.mode === "local");
  const lane = laneView({ bannerShowing, speed, playing, toasts });
  return (
    <ul className="toasts" aria-live="polite" aria-label="Recent happenings">
      <NoticeList />
      {lane.kind === "toasts" && lane.items.map((toast) => <ToastItem key={toast.id} toast={toast} />)}
      {lane.kind === "ticker" && <Ticker key={lane.item.id} toast={lane.item} />}
    </ul>
  );
}

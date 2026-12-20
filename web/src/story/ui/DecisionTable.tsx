import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCivStore } from "../../store";
import { TRACE_CHOICES, TRACE_LIMIT_MAX, TRACE_REASONS, type TraceRecord } from "../contract";
import { CHOICE_COLORS, filtersKey, seriesColor, traceQueryFrom } from "../queries";
import { askStory } from "../storyController";
import { traceKey, useStoryStore } from "../storyStore";
import { contentHeight, pageCovers, pageFor, rowHeightAt, rowTop, visibleRange, type RowLayout } from "../virtual";
import { choicePhrase, whyLine } from "../why";
import { tickLabel } from "./Timeline";
import { useThrottledCiv } from "../../sim/useThrottled";

const ROW_HEIGHT = 30;
const BAR_HEIGHT = 18;
const VIEWPORT = 420;
const OVERSCAN = 12;
const PAGE_SIZE = 120;
const REFRESH_MS = 1500;
const MAX_SCORE = 255;

function expandedExtra(record: TraceRecord | null): number {
  const bars = Math.max(1, record?.options.length ?? 1);
  return bars * BAR_HEIGHT + 44;
}

function ScoreBars({ record }: { record: TraceRecord }) {
  return (
    <div className="trace-detail">
      <p className="trace-detail__why">{whyLine(record)}</p>
      {record.options.length === 0 ? (
        <p className="hint">No scoring this time ({record.reason}): the plan was kept or the choice came from outside.</p>
      ) : (
        <ul className="trace-bars" aria-label="Scored options">
          {record.options.map((option) => (
            <li key={option.choice} className="trace-bars__row">
              <span className="trace-bars__label">{choicePhrase(option.choice)}</span>
              <span className="trace-bars__track">
                <span
                  className="trace-bars__fill"
                  style={{ width: `${Math.min(100, (option.score / MAX_SCORE) * 100)}%`, background: seriesColor(CHOICE_COLORS, option.choice) }}
                />
              </span>
              <span className="trace-bars__value mono">{option.score}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Filters() {
  const filters = useStoryStore((state) => state.filters);
  const setFilters = useStoryStore((state) => state.setFilters);
  const pinned = useStoryStore((state) => state.pinned);
  const citizens = useThrottledCiv((state) => state.frame?.citizens);
  const settlements = useThrottledCiv((state) => state.frame?.settlements);
  const names = useCivStore((state) => state.citizenNames);
  const sortedCitizens = useMemo(
    () => (citizens ?? []).map((citizen) => ({ id: citizen.id, name: citizen.name ?? names[citizen.id] ?? `#${citizen.id}` })).sort((a, b) => a.name.localeCompare(b.name)),
    [citizens, names],
  );
  const [pinError, setPinError] = useState<string | null>(null);
  const citizen = filters.citizen;
  const isPinned = citizen !== null && pinned.includes(citizen);

  const togglePin = () => {
    if (citizen === null) return;
    const kind = isPinned ? "unpin" : "pin";
    askStory({ kind, citizen })
      .then((outcome) => {
        const next = isPinned ? pinned.filter((id) => id !== citizen) : outcome.ok ? pinned.concat(citizen) : pinned;
        useStoryStore.getState().setPinned(next);
        setPinError(outcome.ok || isPinned ? null : (outcome.message ?? "Could not pin."));
      })
      .catch((error: unknown) => setPinError(error instanceof Error ? error.message : String(error)));
  };

  return (
    <div className="trace-filters" role="group" aria-label="Decision filters">
      <label className="field">
        <span className="field__label">Citizen</span>
        <select value={citizen ?? ""} onChange={(event) => setFilters({ citizen: event.target.value === "" ? null : Number(event.target.value) })}>
          <option value="">Everyone (sampled)</option>
          {sortedCitizens.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">Settlement</span>
        <select value={filters.settlement ?? ""} onChange={(event) => setFilters({ settlement: event.target.value === "" ? null : Number(event.target.value) })}>
          <option value="">Any</option>
          <option value="0">No settlement</option>
          {(settlements ?? []).map((settlement) => (
            <option key={settlement.id} value={settlement.id}>
              {settlement.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">Choice</span>
        <select value={filters.choice ?? ""} onChange={(event) => setFilters({ choice: event.target.value === "" ? null : event.target.value })}>
          <option value="">Any</option>
          {TRACE_CHOICES.map((choice) => (
            <option key={choice} value={choice}>
              {choicePhrase(choice)}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field__label">Reason</span>
        <select value={filters.reason ?? ""} onChange={(event) => setFilters({ reason: event.target.value === "" ? null : event.target.value })}>
          <option value="">Any</option>
          {TRACE_REASONS.map((reason) => (
            <option key={reason} value={reason}>
              {reason}
            </option>
          ))}
        </select>
      </label>
      <label className="trace-filters__check">
        <input type="checkbox" checked={filters.switchesOnly} onChange={(event) => setFilters({ switchesOnly: event.target.checked })} />
        Switches only
      </label>
      {citizen !== null && (
        <button type="button" className="btn btn--small" onClick={togglePin} title="A pinned citizen keeps every decision in the global trace (up to 8)">
          {isPinned ? "Unpin" : "Pin full history"}
        </button>
      )}
      {pinError && <span className="historian__error">{pinError}</span>}
    </div>
  );
}

export function DecisionTable() {
  const filters = useStoryStore((state) => state.filters);
  const window = useStoryStore((state) => state.window);
  const page = useStoryStore((state) => state.page);
  const expandedKey = useStoryStore((state) => state.expandedKey);
  const mode = useCivStore((state) => state.mode);
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inFlight = useRef(false);
  const lastRequest = useRef<string>("");
  const key = filtersKey(filters, window);

  const total = page?.total ?? 0;
  const expandedPosition = page && expandedKey !== null ? page.records.findIndex((record) => traceKey(record) === expandedKey) : -1;
  const expandedRecord = expandedPosition >= 0 && page ? (page.records[expandedPosition] ?? null) : null;
  const layout: RowLayout = {
    total,
    rowHeight: ROW_HEIGHT,
    expandedIndex: expandedPosition >= 0 && page ? page.offset + expandedPosition : null,
    expandedExtra: expandedExtra(expandedRecord),
  };
  const range = visibleRange(layout, scrollTop, VIEWPORT, OVERSCAN);

  const load = useCallback(
    (force: boolean) => {
      if (mode !== "local" || inFlight.current) return;
      const current = useStoryStore.getState().page;
      const wanted = pageFor(range, PAGE_SIZE, TRACE_LIMIT_MAX);
      const signature = `${key}|${wanted.offset}|${wanted.limit}`;
      if (!force && signature === lastRequest.current && pageCovers(current, range)) return;
      inFlight.current = true;
      lastRequest.current = signature;
      askStory({ kind: "trace", query: traceQueryFrom(filters, window, wanted.offset, wanted.limit) })
        .then((result) => {
          useStoryStore.getState().setPage(result);
          useStoryStore.getState().setError(null);
        })
        .catch((error: unknown) => useStoryStore.getState().setError(error instanceof Error ? error.message : String(error)))
        .finally(() => {
          inFlight.current = false;
        });
    },
    [filters, window, key, mode, range.start, range.end],
  );

  useEffect(() => {
    lastRequest.current = "";
    scrollRef.current?.scrollTo({ top: 0 });
    setScrollTop(0);
  }, [key]);

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => load(true), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const rows: { index: number; record: TraceRecord | null }[] = [];
  for (let index = range.start; index < range.end; index += 1) {
    const local = page ? index - page.offset : -1;
    rows.push({ index, record: page && local >= 0 && local < page.records.length ? (page.records[local] ?? null) : null });
  }

  return (
    <section className="story-pane trace-table" aria-labelledby="trace-table-title">
      <header className="story-pane__head">
        <h2 id="trace-table-title" className="story-pane__title">
          Decisions
        </h2>
        <span className="hint mono">{page ? `${page.total.toLocaleString("en-US")} ${filters.citizen === null ? "sampled " : ""}decisions` : "…"}</span>
      </header>
      <Filters />
      <div className="trace-table__head" aria-hidden="true">
        <span>When</span>
        <span>Who</span>
        <span>Choice</span>
        <span>Reason</span>
        <span>Needs</span>
      </div>
      <div
        ref={scrollRef}
        className="trace-table__scroll"
        style={{ height: VIEWPORT }}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        role="list"
        aria-label="Decision records, newest first"
      >
        {total === 0 ? (
          <p className="empty">{page ? "No decisions match these filters." : "Reading the trace…"}</p>
        ) : (
          <div style={{ height: contentHeight(layout), position: "relative" }}>
            {rows.map(({ index, record }) => {
              const recordKey = record ? traceKey(record) : null;
              const expanded = recordKey !== null && recordKey === expandedKey;
              return (
                <div key={index} role="listitem" className="trace-row" style={{ top: rowTop(layout, index), height: rowHeightAt(layout, index) }}>
                  {record ? (
                    <>
                      <button
                        type="button"
                        className="trace-row__main"
                        aria-expanded={expanded}
                        onClick={() => useStoryStore.getState().setExpandedKey(expanded ? null : recordKey)}
                      >
                        <span className="mono">{tickLabel(record.tick)}</span>
                        <span className="trace-row__who">{record.name ?? `#${record.citizen}`}</span>
                        <span className="trace-row__choice">
                          <span className="trace-row__dot" style={{ background: seriesColor(CHOICE_COLORS, record.choice) }} aria-hidden="true" />
                          {choicePhrase(record.choice, record.goal)}
                          {record.flags.flip_flop ? (
                            <span className="badge badge--watch">flip-flop</span>
                          ) : record.flags.switch ? (
                            <span className="badge">switch</span>
                          ) : null}
                        </span>
                        <span>{record.reason}</span>
                        <span className="mono">
                          H{record.hunger} E{record.energy}
                        </span>
                      </button>
                      {expanded && <ScoreBars record={record} />}
                    </>
                  ) : (
                    <span className="trace-row__placeholder" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

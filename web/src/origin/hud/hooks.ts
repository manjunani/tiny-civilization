import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useCivStore } from "../../store";
import { nodeIndex } from "../lineage";
import type { OriginState } from "../slice";
import type { SpeciesNode } from "../types";

export function useOrigin<T>(selector: (origin: OriginState) => T): T {
  return useCivStore((state) => selector(state.origin));
}

export function useSpeciesIndex(): Map<number, SpeciesNode> {
  const tree = useOrigin((origin) => origin.tree);
  return useMemo(() => nodeIndex(tree), [tree]);
}

export function speciesLabel(index: ReadonlyMap<number, SpeciesNode>, species: number | null, fallback: string | null = null): string {
  if (species === null) return fallback ?? "an unknown lineage";
  const node = index.get(species);
  if (node) return node.epithet && !node.name.includes(node.epithet) ? `${node.name} ${node.epithet}` : node.name;
  return fallback ?? `Species ${species}`;
}

export function useThrottled<T>(value: T, intervalMs: number): T {
  const [shown, setShown] = useState(value);
  const lastAt = useRef(0);
  useEffect(() => {
    const now = performance.now();
    const wait = intervalMs - (now - lastAt.current);
    if (wait <= 0) {
      lastAt.current = now;
      setShown(value);
      return;
    }
    const timer = setTimeout(() => {
      lastAt.current = performance.now();
      setShown(value);
    }, wait);
    return () => clearTimeout(timer);
  }, [value, intervalMs]);
  return shown;
}

export function useElementWidth<T extends HTMLElement>(fallback: number): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setWidth(Math.max(1, element.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

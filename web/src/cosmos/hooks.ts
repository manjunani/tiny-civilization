import { useCivStore } from "../store";
import type { Kardashev } from "./contract";
import { useCosmosStore, type CosmosState } from "./store";

export function useCosmos<T>(selector: (state: CosmosState) => T): T {
  return useCosmosStore(selector);
}

export function useKardashev(): Kardashev | null {
  const earth = useCivStore((state) => (state.origin.active ? null : (state.frame?.kardashev ?? null)));
  const view = useCosmosStore((state) => state.view);
  if (view?.phase === "Eons") return view.kardashev;
  return earth ?? view?.kardashev ?? null;
}

export function useInEons(): boolean {
  return useCosmosStore((state) => state.view?.phase === "Eons");
}

export function usePreview(): boolean {
  return useCosmosStore((state) => state.preview);
}

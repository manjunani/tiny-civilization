import { usePreview } from "../hooks";

export function CosmosPreviewBadge() {
  const preview = usePreview();
  if (!preview) return null;
  return (
    <span
      className="cosmos-preview"
      role="note"
      title="This civ.wasm has no Kardashev exports yet, so fixture files and a small TypeScript stand-in fill these views. The real rules arrive with the Rust core."
    >
      Preview data
    </span>
  );
}

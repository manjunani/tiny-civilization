import { useStoryStore } from "../storyStore";

export function StoryPreviewBadge() {
  const preview = useStoryStore((state) => state.preview);
  if (!preview) return null;
  return (
    <span
      className="story-preview"
      role="note"
      title="This civ.wasm has no wave 4 trace, genealogy or allele exports yet, so a small TypeScript stand-in invents these numbers from the live frame. The real data arrives with the Rust core."
    >
      Preview data
    </span>
  );
}

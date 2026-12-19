export const XR_MODE = "immersive-ar";
export const XR_REQUIRED_FEATURES = ["local-floor"];
export const XR_OPTIONAL_FEATURES = ["plane-detection", "anchors", "hit-test", "hand-tracking"];

export async function xrSupport(): Promise<boolean> {
  const xr = typeof navigator === "undefined" ? undefined : navigator.xr;
  if (!xr) return false;
  try {
    return await xr.isSessionSupported(XR_MODE);
  } catch {
    return false;
  }
}

export function emulatorRequested(search: string): boolean {
  return new URLSearchParams(search).get("xr") === "emu";
}

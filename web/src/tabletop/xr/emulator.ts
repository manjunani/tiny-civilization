export const EMULATED_ROOM = "office_small";

let installed: Promise<void> | null = null;

export function installEmulator(): Promise<void> {
  installed ??= (async () => {
    const [{ XRDevice, metaQuest3 }, { SyntheticEnvironmentModule }] = await Promise.all([import("iwer"), import("@iwer/sem")]);
    const device = new XRDevice(metaQuest3);
    device.installRuntime({ forceInstall: true });
    device.installSEM(SyntheticEnvironmentModule);
    device.primaryInputMode = "hand";
    (globalThis as { tabletopXrDevice?: unknown }).tabletopXrDevice = device;
    await device.sem?.loadDefaultEnvironment(EMULATED_ROOM);
  })();
  return installed;
}

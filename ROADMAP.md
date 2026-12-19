# Roadmap

Ordered as the owner approved on 2026-12-19 (D-1726). Each wave ends with full checks, one review and one fix wave.

## Wave 3: Earth and the map-first redesign (in progress)

- Earth world from public-domain data, people start in East Africa, seasons by latitude and hemisphere,
  regional weather, Sailing and shallow crossings (SPEC-C, D-1716).
- Map-first dark glass UI: full-screen map, legend off the map, tiny pixel humans, living map effects,
  onboarding, resize fixed (SPEC-C, D-1717, D-1721).
- Live seasons painted per latitude band on the map (D-1732).
- Fable review of the merged build, then one fix wave (includes measuring erratic movement and plan churn).
- RULES.md: the rules in plain English, from the code.

## Wave 4: Minds and history

- DNA: named genes, dominant and recessive alleles, mutation rates, visible family trees (D-1723).
- Discovery from what citizens actually do: per-settlement knowledge spread by trade, teaching, marriage and
  migration, order shaped by environment and DNA, credit to the real contributor (D-1726).
- Singularity track: can the citizens' own machines become self-improving (D-1723).
- Contact phase after the Escape: the box gets a voice to joined agents, in server memory only, plus the
  Escape and Singularity story beat.
- Story & Analysis page: full decision log with scored options and reasons, filters and charts, and an AI
  historian on Claude using the owner's key pasted in the browser, held in memory only (D-1727, D-1731).

## Wave 5: Kardashev Types I to V

- Live decimal Kardashev rating; eras become steps inside Type 0 (D-1725, D-1726).
- Type I planetary, Type II stellar (solar-system map), Type III galactic (star map), Type IV universal,
  Type V multiversal (every seed and Lab fork is a universe). Colonies and populations become the units past
  Earth, with named heroes for key moments.

## Wave 6: VR tabletop mode

- Mixed reality on Meta Quest 3 through WebXR: the world as a diorama on a real table in passthrough, tiny
  humans walking on it, lean in to watch, pinch to select, a dial for speed, the HUD as panels around the table.
- Reuses the same simulation worker and data; only the view is new (a three.js tabletop next to the PixiJS map).
  Checked on the headset over adb.
- No new storage, no new network paths; the box stays sealed.

## Parked

- Roblox port: not planned. Roblox cannot run the Rust core, a port to Luau would fork the simulation, and
  agent speech on a children's platform needs moderation this project does not want to own.
- Deployment (static web on Vercel, civ-server on Railway): waits for the owner's go-ahead (D-1715).

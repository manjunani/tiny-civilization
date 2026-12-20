import { Application, CanvasSource, Container, Graphics, Sprite, Texture } from "pixi.js";
import "pixi.js/unsafe-eval";
import { CELL_PX, OriginLayer } from "../origin/map/originLayer";
import { ORIGIN_SEASON_TICKS, ORIGIN_TILES_X, ORIGIN_TILES_Y } from "../origin/types";
import { setCameraMoving, sim, TICKS_PER_YEAR } from "../sim/controller";
import { createEffectLimiter, effectAllowedAtSpeed, spokenText, tierEvents } from "../sim/eventTiers";
import { dayNightShown, nextTickRate, skyTint, type TickRateSample } from "../sim/time";
import type { ActiveDirective, CitizenDetail, Era, Frame, GridPoint, Settlement, TerrainView } from "../sim/types";
import { useCivStore, type Camera, type InfluenceTool } from "../store";
import { createSpriteAtlas, type SpriteAtlas } from "./atlas";
import { coverClamp, fillZoom, shortestWrapTarget, wrapCopies, wrapValue } from "./camera";
import { CitizenLayer, FAR_BODY_SCREEN_PX, bodyWorldSize, tileCenter } from "./citizens";
import {
  buildingsSignature,
  drawBuildings,
  drawRelations,
  drawRelayBeams,
  drawRivers,
  drawTradeLines,
  relationsSignature,
} from "./decor";
import { EffectsLayer, type WeatherFx } from "./effects";
import {
  MID_TILE_PX,
  eventFocus,
  latitudeAt,
  populationCenter,
  resizeCamera,
  revealAround,
  usableView,
  wrappedWorldToScreen,
  zoomTier,
  type ScreenRect,
  type ViewSize,
} from "./geo";
import { applyPinch, pickRadiusFor, pinchStep, type ScreenPoint } from "./gesture";
import { LabelLayer } from "./labels";
import { LoreLayer } from "./loreLayer";
import { RealmLayer } from "./realmLayer";
import { HerdLayer } from "./herdLayer";
import { SagaLayer } from "./sagaLayer";
import { leaderIds } from "./labelTiers";
import { emitCameraMove, markManualMove, registerMapControls, releaseMapControls, type MapControls } from "./mapApi";
import { daysPerYear, maskStep, originYearPhase, phaseOfStep, seasonMask, yearPhase } from "./seasons";
import { SettlementMarkers } from "./settlementMarkers";
import { BLIGHT_COLOR, BUILDING_OUTLINE, DEEP_OCEAN, ERA_FOCUS_MS, MAP_BACKGROUND, PATH_COLOR, TARGET_COLOR, TILE_PX } from "./palette";
import { TerrainPainter, type MapPainter } from "./terrainPainter";
import { CoastLayer } from "./coastLayer";
import { assetsMatchTerrain, loadEarthAssets, type EarthAssets } from "./earthAssets";
import { SmoothPainter } from "./smoothPainter";
import { alleleTint } from "../story/dna";
import { useStoryStore } from "../story/storyStore";

const DRAG_THRESHOLD_PX = 4;
const MAX_ZOOM = 14;
const FOCUS_ZOOM_FACTOR = 2;
const BUILDING_MIN_WORLD_PX = (2 * TILE_PX) / MID_TILE_PX;
const HUD_SURFACES = ".hud .glass, .hud .toast, .hud .ticker, .hud .banner";
const HUD_RECTS_REFRESH_MS = 400;
const ORIGIN_ZOOM_EARTH = 2.5;
const ORIGIN_ZOOM_ISLAND = 3.2;
const PICK_RADIUS_SCREEN_PX = 10;
const ORGANISM_PICK_SCREEN_PX = 12;
const BLIGHT_RADIUS_TILES = 6;
const IDLE_FRAME_MS = 1000 / 30;
const CAMERA_EMIT_MS = 100;
const CAMERA_SETTLE_MS = 160;
const CAMERA_STORE_MAX_MS = 1000;
const INERTIA_DECAY_MS = 260;
const INERTIA_MIN_SPEED = 0.02;
const FOLLOW_EASE = 0.16;
const VEIL_RADIUS = 5;
const VEIL_ALPHA = 120;
const BRONZE_ERA_INDEX = 2;
const RELAY_RUNG = 4;
const ERA_ORDER: readonly Era[] = ["Stone", "Agrarian", "Bronze", "Classical", "Industrial", "Information"];

interface CameraTween {
  from: Camera;
  to: Camera;
  startedAt: number;
  durationMs: number;
}

interface PointerState {
  id: number;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastAt: number;
  vx: number;
  vy: number;
  dragging: boolean;
}

type StoreState = ReturnType<typeof useCivStore.getState>;

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function pointOf(point: GridPoint): { x: number; y: number } {
  return Array.isArray(point) ? { x: point[0], y: point[1] } : point;
}

function eraOf(value: string | undefined): Era {
  const found = ERA_ORDER.find((era) => value === era || (value ?? "").startsWith(era));
  return found ?? "Stone";
}

function weatherFx(weather: string | undefined): WeatherFx {
  if (weather === "Rain") return "rain";
  if (weather === "Storm") return "storm";
  if (weather === "Snow") return "snow";
  return "none";
}

export class MapScene {
  private readonly world = new Container();
  private readonly overlay = new Container();
  private readonly terrainLayer = new Container();
  private readonly winterLayer = new Container();
  private readonly riverLayer = new Graphics();
  private readonly relationLayer = new Graphics();
  private readonly tradeLayer = new Graphics();
  private readonly relayLayer = new Graphics();
  private readonly buildingLayer = new Graphics();
  private readonly directiveLayer = new Graphics();
  private readonly pathLayer = new Graphics();
  private readonly overlayLayer = new Graphics();
  private readonly nightLayer = new Graphics();
  private readonly atlas: SpriteAtlas;
  private readonly citizens: CitizenLayer;
  private readonly effects: EffectsLayer;
  private readonly labels = new LabelLayer();
  private readonly lore = new LoreLayer();
  private readonly saga = new SagaLayer();
  private readonly realm = new RealmLayer();
  private readonly herds = new HerdLayer();
  private hoverSettlement: number | null = null;
  private readonly markers = new SettlementMarkers();
  private readonly origin = new OriginLayer(ORIGIN_TILES_X, ORIGIN_TILES_Y);
  private hoverOrganism = false;
  private readonly limiter = createEffectLimiter();

  private painter: MapPainter | null = null;
  private readonly coast = new CoastLayer();
  private earthAssets: EarthAssets | null = null;
  private earthAssetsRequested = false;
  private terrain: TerrainView | null = null;
  private chunkTextures: Texture[] = [];
  private winterTextures: Texture[] = [];
  private seasonCanvas: HTMLCanvasElement | null = null;
  private seasonTexture: Texture | null = null;
  private seasonSprite: Sprite | null = null;
  private seasonStep = -1;
  private wraps = false;
  private veilMask: Uint8Array | null = null;
  private veilCanvas: HTMLCanvasElement | null = null;
  private veilImage: ImageData | null = null;
  private veilTexture: Texture | null = null;
  private veilSprite: Sprite | null = null;
  private camera: Camera = { x: 0, y: 0, zoom: 1 };
  private lastView: ViewSize = { width: 1024, height: 768 };
  private fitZoom = 1;
  private tween: CameraTween | null = null;
  private inertia: { vx: number; vy: number } | null = null;
  private pointer: PointerState | null = null;
  private readonly touches = new Map<number, ScreenPoint>();
  private pinching = false;
  private lastPointerType = "mouse";
  private hoverTile: { x: number; y: number } | null = null;
  private hoverCitizen: number | null = null;
  private lastBuildingsSignature = "";
  private lastDirectivesSignature = "";
  private lastRelationsSignature = "";
  private lastTradeSignature = "";
  private relayBeams = 0;
  private openedOnOrigin = false;
  private cameraEmitAt = Number.NEGATIVE_INFINITY;
  private cameraEmitTimer: ReturnType<typeof setTimeout> | null = null;
  private cameraSettleTimer: ReturnType<typeof setTimeout> | null = null;
  private cameraStoreAt = Number.NEGATIVE_INFINITY;
  private rafId = 0;
  private dirty = true;
  private ambient = false;
  private lastRenderAt = 0;
  private reducedMotion = false;
  private tickRate: TickRateSample | null = null;
  private readonly motionQuery: MediaQueryList | null;
  private unsubscribe: (() => void) | null = null;
  private unsubscribeStory: (() => void) | null = null;
  private readonly resizeObserver: ResizeObserver;
  private destroyed = false;
  private readonly controls: MapControls;

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
  ) {
    this.atlas = createSpriteAtlas();
    this.citizens = new CitizenLayer(this.atlas);
    this.effects = new EffectsLayer(this.atlas);
    this.world.addChild(
      this.terrainLayer,
      this.winterLayer,
      this.riverLayer,
      this.coast.world,
      this.realm.under,
      this.origin.world,
      this.relationLayer,
      this.tradeLayer,
      this.buildingLayer,
      this.lore.world,
      this.saga.world,
      this.realm.world,
      this.herds.world,
      this.relayLayer,
      this.directiveLayer,
      this.pathLayer,
      this.citizens.world,
      this.effects.world,
      this.overlayLayer,
    );
    this.overlay.addChild(this.nightLayer, this.markers.screen, this.saga.screen, this.labels.screen, this.herds.screen, this.citizens.screen, this.effects.screen);
    this.nightLayer.rect(0, 0, 1, 1).fill(0xffffff);
    this.nightLayer.visible = false;
    this.motionQuery = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
    this.reducedMotion = this.motionQuery?.matches ?? false;
    this.motionQuery?.addEventListener("change", this.onMotionChange);
    this.bindPointer();
    const initial = this.measure();
    if (usableView(initial)) this.lastView = initial;
    this.watchResolution();
    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(host);
    this.controls = {
      panBy: (dx, dy) => this.panBy(dx, dy),
      zoomBy: (factor) => {
        const { width, height } = this.viewSize();
        this.zoomAt(width / 2, height / 2, factor);
      },
      fitWorld: (smooth) => this.fitToView(smooth ?? true),
      flyToOrigin: (smooth) => this.flyToOrigin(smooth ?? true),
      centerOnTile: (x, y, smooth) => this.focusTile(x, y, smooth ?? true),
      viewSize: () => this.viewSize(),
      screenPointOfTile: (x, y) => this.screenPointOfWorld(tileCenter(x), tileCenter(y)),
      guidePoint: () => {
        const id = this.effects.guideCitizen;
        if (id === null) return null;
        const position = this.citizens.positionOf(id, performance.now());
        return position ? this.screenPointOfWorld(position.x, position.y) : null;
      },
      citizenScreenPoint: (id) => {
        const position = this.citizens.positionOf(id, performance.now());
        return position ? this.screenPointOfWorld(position.x, position.y) : null;
      },
      captureFrame: (draw) => this.captureFrame(draw),
      centerTile: () => {
        if (!this.painter) return null;
        const { width, height } = this.viewSize();
        const tile = this.screenToTile(width / 2, height / 2);
        const columns = this.painter.width;
        return { x: this.wraps ? wrapValue(tile.x, columns) : tile.x, y: tile.y };
      },
    };
    registerMapControls(this.controls);
  }

  static async create(host: HTMLElement): Promise<MapScene> {
    const app = new Application();
    await app.init({
      width: Math.max(2, host.clientWidth),
      height: Math.max(2, host.clientHeight),
      background: MAP_BACKGROUND,
      antialias: true,
      autoDensity: true,
      autoStart: false,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: "webgl",
    });
    app.ticker.stop();
    app.canvas.classList.add("map-canvas");
    app.canvas.tabIndex = 0;
    app.canvas.setAttribute("role", "application");
    app.canvas.setAttribute(
      "aria-label",
      "World map. Drag or use W A S D and the arrow keys to pan, the wheel or plus and minus to zoom, 0 for the whole world, F to follow. Click a citizen or a settlement to inspect.",
    );
    host.appendChild(app.canvas);
    const scene = new MapScene(app, host);
    scene.attachStore();
    return scene;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    releaseMapControls(this.controls);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.cancelSmoothBuild();
    if (this.cameraEmitTimer !== null) clearTimeout(this.cameraEmitTimer);
    if (this.cameraSettleTimer !== null) clearTimeout(this.cameraSettleTimer);
    setCameraMoving(false);
    this.unsubscribe?.();
    this.unsubscribeStory?.();
    this.motionQuery?.removeEventListener("change", this.onMotionChange);
    this.resizeObserver.disconnect();
    this.resolutionQuery?.removeEventListener("change", this.onResolutionChange);
    this.unbindPointer();
    this.citizens.destroy();
    this.effects.destroy();
    this.labels.destroy();
    this.lore.destroy();
    this.saga.destroy();
    this.realm.destroy();
    this.herds.destroy();
    this.markers.destroy();
    this.origin.destroy();
    this.coast.destroy();
    this.world.destroy({ children: true });
    this.overlay.destroy({ children: true });
    this.app.destroy({ removeView: true }, { children: true, texture: false, textureSource: false });
    this.destroyTerrainTextures();
    this.atlas.destroy();
  }

  private readonly onMotionChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
    this.requestRender();
  };

  private requestRender(): void {
    this.dirty = true;
    this.wake();
  }

  private wake(): void {
    if (this.rafId === 0 && !this.destroyed) this.rafId = requestAnimationFrame(this.onAnimationFrame);
  }

  private readonly onAnimationFrame = (now: number): void => {
    this.rafId = 0;
    if (this.destroyed || useCivStore.getState().tabletopOpen) return;
    const interactive = this.stepCamera(now);
    const animating = this.ambient || this.citizens.interpolating(now) || this.realm.animating(now);
    if (!this.dirty && !interactive && !animating) return;
    if (!this.dirty && !interactive && now - this.lastRenderAt < IDLE_FRAME_MS - 1) {
      this.wake();
      return;
    }
    this.renderNow(now);
    this.wake();
  };

  private renderNow(now: number): void {
    const state = useCivStore.getState();
    if (state.labOpen || state.storyOpen || state.tabletopOpen || !this.hasArea()) {
      this.dirty = false;
      this.ambient = false;
      this.lastRenderAt = now;
      return;
    }
    const view = this.viewSize();
    const tier = zoomTier(TILE_PX * this.camera.zoom);
    const far = tier === "far";
    const scaledWrap = this.scaledWrapWidth();
    const screenRect = { left: 0, top: 0, right: view.width, bottom: view.height };
    const settlements = state.frame?.settlements ?? [];
    if (state.origin.active) this.origin.layout(this.camera, tier, view, this.wraps);
    const settlementSets = this.settlementSetsFor(settlements);
    this.citizens.layout(now, this.camera, tier, state.selectedId, state.citizenNames, this.reducedMotion, view, {
      settledHidden: far ? settlementSets.ids : null,
      scaledWrapWidth: scaledWrap,
      leaders: settlementSets.leaders,
    });
    if (this.hoverCitizen !== null) {
      this.citizens.setHover(this.hoverCitizen, this.nameOf(this.hoverCitizen), now, this.camera, scaledWrap, view.width);
    } else {
      this.citizens.setHover(null, null, now, this.camera, scaledWrap, view.width);
    }
    const effectsActive = this.effects.update(
      now,
      this.camera,
      view,
      (id) => this.citizens.positionOf(id, now),
      bodyWorldSize(this.camera.zoom, far ? FAR_BODY_SCREEN_PX : undefined),
      this.reducedMotion,
      scaledWrap,
    );
    this.buildingLayer.visible = !far;
    this.coast.layout(this.camera.zoom, this.tween === null);
    this.lore.layout(far);
    this.saga.layout(this.camera, screenRect, tier === "near" && !state.origin.active, scaledWrap);
    this.realm.layout(now, far, this.camera.zoom);
    this.herds.layout(this.camera, tier, scaledWrap, view.width);
    this.lore.drawRivalries(
      state.frame?.rivalries ?? [],
      (id) => this.citizens.positionOf(id, now),
      tier === "near" && !state.origin.active,
      state.selectedId,
      this.wraps ? this.worldSize().width : 0,
    );
    this.markers.layout(this.camera, screenRect, settlements, far && !state.origin.active, state.selectedSettlement, scaledWrap);
    this.labels.layout(this.camera, screenRect, settlements, scaledWrap, this.hudRects(now), this.cameraSettleTimer === null);
    this.drawPath(state, now);
    if (state.frame) this.tickRate = nextTickRate(state.mode === "live" ? this.tickRate : null, state.frame.tick, now);
    const sky = state.frame && dayNightShown(state.mode, state.speed, this.tickRate?.rate ?? null) ? skyTint(state.frame.tick) : null;
    this.nightLayer.visible = sky !== null && sky.alpha > 0;
    this.nightLayer.alpha = sky?.alpha ?? 0;
    if (sky) this.nightLayer.tint = sky.color;
    this.nightLayer.scale.set(view.width, view.height);
    const relayPulse = this.relayBeams > 0 && !this.reducedMotion;
    this.relayLayer.alpha = relayPulse ? 0.7 + 0.3 * Math.sin(now / 420) : 1;
    this.renderPasses(view);
    this.dirty = false;
    this.lastRenderAt = now;
    this.ambient = effectsActive || relayPulse || (state.following && state.selectedId !== null);
  }

  private settlementSets: { source: readonly Settlement[]; ids: Set<number>; leaders: ReturnType<typeof leaderIds> } | null = null;

  private settlementSetsFor(settlements: readonly Settlement[]): { ids: Set<number>; leaders: ReturnType<typeof leaderIds> } {
    const cached = this.settlementSets;
    if (cached && cached.source === settlements) return cached;
    const next = { source: settlements, ids: new Set(settlements.map((settlement) => settlement.id)), leaders: leaderIds(settlements) };
    this.settlementSets = next;
    return next;
  }

  private captureFrame(draw: (canvas: HTMLCanvasElement) => void): boolean {
    if (this.destroyed || !this.hasArea()) return false;
    const state = useCivStore.getState();
    if (state.labOpen || state.storyOpen || state.tabletopOpen) return false;
    this.renderNow(performance.now());
    draw(this.app.canvas);
    return true;
  }

  private hudRectsAt = Number.NEGATIVE_INFINITY;
  private hudRectsCache: ScreenRect[] = [];

  private hudRects(now: number): ScreenRect[] {
    if (now - this.hudRectsAt < HUD_RECTS_REFRESH_MS) return this.hudRectsCache;
    this.hudRectsAt = now;
    const origin = this.app.canvas.getBoundingClientRect();
    this.hudRectsCache = Array.from(document.querySelectorAll(HUD_SURFACES), (element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left - origin.left, top: rect.top - origin.top, right: rect.right - origin.left, bottom: rect.bottom - origin.top };
    }).filter((rect) => rect.right > rect.left && rect.bottom > rect.top);
    return this.hudRectsCache;
  }

  private scaledWrapWidth(): number {
    return this.wraps ? this.worldSize().width * this.camera.zoom : 0;
  }

  private screenPointOfWorld(worldX: number, worldY: number): { x: number; y: number } {
    return wrappedWorldToScreen(this.camera, worldX, worldY, this.scaledWrapWidth(), this.viewSize().width);
  }

  private renderPasses(view: ViewSize): void {
    const renderer = this.app.renderer;
    const offsets = this.wraps ? wrapCopies(this.camera.x, this.scaledWrapWidth(), view.width) : [0];
    offsets.forEach((offset, index) => {
      this.world.position.set(this.camera.x + offset, this.camera.y);
      renderer.render({ container: this.world, clear: index === 0 });
    });
    this.world.position.set(this.camera.x, this.camera.y);
    renderer.render({ container: this.overlay, clear: false });
  }

  private applyGeneOverlay(alleles: ReadonlyMap<number, number> | null): void {
    if (alleles === null) {
      this.citizens.setTintOverride(null);
    } else {
      const tints = new Map<number, number>();
      for (const [id, allele] of alleles) tints.set(id, alleleTint(allele));
      this.citizens.setTintOverride(tints);
    }
    this.requestRender();
  }

  private nameOf(id: number): string | null {
    const state = useCivStore.getState();
    const summary = state.frame?.citizens.find((citizen) => citizen.id === id);
    const name = summary?.name ?? state.citizenNames[id];
    if (!summary) return name ?? null;
    const house = summary.house === undefined ? null : (state.frame?.houses ?? []).find((entry) => entry.id === summary.house);
    const base = `${name ?? `Citizen #${id}`} · ${summary.occupation}`;
    return house ? `${base} · ${house.name}` : base;
  }

  private attachStore(): void {
    const initial = useCivStore.getState();
    this.syncOrigin(initial, null);
    if (initial.terrain) this.onTerrain(initial.terrain);
    if (initial.frame) this.onFrame(initial.frame, initial);
    this.updateCursor(initial.tool);
    this.unsubscribe = useCivStore.subscribe((state, previous) => this.onStoreChange(state, previous));
    this.unsubscribeStory = useStoryStore.subscribe((state, previous) => {
      if (state.overlay.alleles === previous.overlay.alleles) return;
      this.applyGeneOverlay(state.overlay.alleles);
    });
  }

  private syncOrigin(state: StoreState, previous: StoreState | null): void {
    const origin = state.origin;
    const before = previous?.origin ?? null;
    if (origin === before) return;
    if (!before || origin.active !== before.active) this.origin.setActive(origin.active);
    if (!origin.active) return;
    let changed = false;
    if (!before || origin.frame !== before.frame) {
      this.origin.setFrame(origin.frame);
      if (origin.frame) this.updateSeason(originYearPhase(origin.frame.tick, ORIGIN_SEASON_TICKS), daysPerYear(ORIGIN_SEASON_TICKS * 4));
      changed = true;
    }
    if (!before || origin.tree !== before.tree) {
      this.origin.setTree(origin.tree);
      changed = true;
    }
    if (!before || origin.field !== before.field || origin.fieldKind !== before.fieldKind) {
      this.origin.setField(origin.fieldKind ? origin.field : null);
      changed = true;
    }
    if (!before || origin.selection !== before.selection || origin.speciesFocus !== before.speciesFocus || origin.lostTrack !== before.lostTrack) {
      this.origin.setMarks({ selection: origin.lostTrack ? null : origin.selection, focusSpecies: origin.speciesFocus });
      changed = true;
    }
    if (changed) this.requestRender();
  }

  private onStoreChange(state: StoreState, previous: StoreState): void {
    this.syncOrigin(state, previous);
    if (state.terrain !== previous.terrain) this.onTerrain(state.terrain);
    if (state.frame !== previous.frame && state.frame) this.onFrame(state.frame, state);
    if (state.fresh !== previous.fresh) this.onFresh(state);
    if (state.selectedId !== previous.selectedId || state.detail !== previous.detail || state.selectedSettlement !== previous.selectedSettlement) this.requestRender();
    if (state.following !== previous.following) this.requestRender();
    if (state.tool !== previous.tool) {
      this.updateCursor(state.tool);
      this.drawOverlay();
    }
    if (state.settleTarget !== previous.settleTarget) this.drawDirectives();
    if (state.focusRequest !== previous.focusRequest && state.focusRequest) {
      this.focusTile(state.focusRequest.x, state.focusRequest.y, state.focusRequest.smooth, state.focusRequest.offsetX, state.focusRequest.offsetY, state.focusRequest.minTilePx);
    }
    if (state.smoothMap !== previous.smoothMap) {
      if (state.smoothMap) this.requestEarthAssets();
      this.syncPainterMode();
    }
    if (state.relationsOverlay !== previous.relationsOverlay) {
      this.lastRelationsSignature = "";
      this.drawRelationsLayer(state.frame);
    }
    if (state.speed !== previous.speed || state.playing !== previous.playing || state.labOpen !== previous.labOpen || state.storyOpen !== previous.storyOpen || state.tabletopOpen !== previous.tabletopOpen) this.requestRender();
    if (state.guideStep !== previous.guideStep) this.updateGuideTarget(state);
    if (state.titleOpen !== previous.titleOpen && !state.titleOpen && !this.openedOnOrigin && state.frame) {
      this.openedOnOrigin = true;
      this.flyToOrigin(true);
    }
  }

  private destroyChunkTextures(): void {
    for (const texture of this.chunkTextures) texture.destroy(true);
    this.chunkTextures = [];
    for (const texture of this.winterTextures) texture.destroy(true);
    this.winterTextures = [];
  }

  private destroyTerrainTextures(): void {
    this.destroyChunkTextures();
    this.winterLayer.mask = null;
    this.seasonSprite?.destroy();
    this.seasonSprite = null;
    this.seasonTexture?.destroy(true);
    this.seasonTexture = null;
    this.seasonCanvas = null;
    this.seasonStep = -1;
    this.veilSprite?.destroy();
    this.veilSprite = null;
    this.veilTexture?.destroy(true);
    this.veilTexture = null;
  }

  private onTerrain(terrain: TerrainView | null): void {
    this.cancelSmoothBuild();
    this.terrain = terrain;
    this.citizens.clear();
    this.effects.clear();
    this.labels.clear();
    this.lore.clear();
    this.saga.clear();
    this.realm.clear();
    this.herds.clear();
    this.hoverSettlement = null;
    this.lastBuildingsSignature = "";
    this.lastDirectivesSignature = "";
    this.lastRelationsSignature = "";
    this.lastTradeSignature = "";
    this.relayBeams = 0;
    this.openedOnOrigin = false;
    this.markers.clear();
    for (const layer of [this.riverLayer, this.relationLayer, this.tradeLayer, this.relayLayer, this.buildingLayer, this.directiveLayer, this.pathLayer]) {
      layer.clear();
    }
    this.terrainLayer.removeChildren().forEach((child) => child.destroy());
    this.winterLayer.removeChildren().forEach((child) => child.destroy());
    this.destroyTerrainTextures();
    this.veilMask = null;
    this.veilCanvas = null;
    this.veilImage = null;
    if (!terrain) {
      this.painter = null;
      this.wraps = false;
      this.coast.setData(null, 0, 0);
      this.requestRender();
      return;
    }
    this.wraps = terrain.map === "Earth";
    this.mountPainter(terrain, terrain.tiles);
    this.syncPainterMode();
    this.createSeasonMask(terrain);
    drawRivers(this.riverLayer, terrain, (x, y) => this.painter?.riverAt(x, y) ?? false);
    this.labels.setGeoLabels(terrain.labels);
    if (terrain.map === "Earth" && !useCivStore.getState().origin.active) this.createVeil(terrain);
    this.fitToView(false);
    this.requestRender();
  }

  private smoothAssetsFor(terrain: TerrainView): EarthAssets | null {
    if (!useCivStore.getState().smoothMap || !this.earthAssets) return null;
    return assetsMatchTerrain(this.earthAssets, terrain) ? this.earthAssets : null;
  }

  private requestEarthAssetsWhenIdle(): void {
    this.earthAssetsRequested = true;
    const start = () => {
      this.earthAssetsRequested = false;
      if (!this.destroyed) this.requestEarthAssets();
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(start, { timeout: 1500 });
    else setTimeout(start, 200);
  }

  private requestEarthAssets(): void {
    if (this.earthAssetsRequested) return;
    this.earthAssetsRequested = true;
    void loadEarthAssets().then((assets) => {
      if (this.destroyed || !assets) return;
      this.earthAssets = assets;
      this.syncPainterMode();
    });
  }

  private smoothBuild: { painter: SmoothPainter; cancel: () => void } | null = null;

  private cancelSmoothBuild(): void {
    this.smoothBuild?.cancel();
    this.smoothBuild = null;
  }

  private syncPainterMode(): void {
    const terrain = this.terrain;
    const painter = this.painter;
    if (!terrain || !painter) return;
    const assets = this.smoothAssetsFor(terrain);
    if (painter.smooth === (assets !== null)) {
      this.cancelSmoothBuild();
      return;
    }
    if (!assets) {
      this.cancelSmoothBuild();
      this.mountPainter(terrain, painter.tileKinds);
      return;
    }
    if (this.smoothBuild) return;
    let next: SmoothPainter;
    try {
      next = new SmoothPainter(terrain, assets, painter.tileKinds, true);
    } catch (error) {
      console.warn("Smooth map could not be painted; using classic tiles.", error);
      return;
    }
    let handle = 0;
    let cancelled = false;
    const step = (deadline?: IdleDeadline) => {
      handle = 0;
      if (cancelled || this.destroyed) return;
      const budget = deadline ? Math.max(4, Math.min(12, deadline.timeRemaining())) : 8;
      let done: boolean;
      try {
        done = next.paintFor(budget);
      } catch (error) {
        console.warn("Smooth map could not be painted; using classic tiles.", error);
        this.smoothBuild = null;
        return;
      }
      if (!done) {
        schedule();
        return;
      }
      this.smoothBuild = null;
      if (this.terrain === terrain) this.mountPainter(terrain, next.tileKinds, next);
    };
    const schedule = () => {
      handle = typeof requestIdleCallback === "function" ? requestIdleCallback(step, { timeout: 250 }) : window.setTimeout(() => step(), 16);
    };
    this.smoothBuild = {
      painter: next,
      cancel: () => {
        cancelled = true;
        if (handle === 0) return;
        if (typeof cancelIdleCallback === "function") cancelIdleCallback(handle);
        else clearTimeout(handle);
      },
    };
    schedule();
  }



  private mountPainter(terrain: TerrainView, tiles: readonly number[], ready: MapPainter | null = null): void {
    this.terrainLayer.removeChildren().forEach((child) => child.destroy());
    this.winterLayer.removeChildren().forEach((child) => child.destroy());
    this.destroyChunkTextures();
    const assets = this.smoothAssetsFor(terrain);
    const painter = ready ?? new TerrainPainter(terrain, tiles);
    this.painter = painter;
    for (const chunk of painter.chunks) {
      this.chunkTextures.push(this.addChunkSprite(this.terrainLayer, chunk.canvas, chunk.rect.x, chunk.rect.y, painter.smooth));
      this.winterTextures.push(this.addChunkSprite(this.winterLayer, chunk.winterCanvas, chunk.rect.x, chunk.rect.y, painter.smooth));
    }
    this.riverLayer.visible = !painter.smooth;
    this.coast.setData(painter.smooth && assets ? assets.vectors : null, terrain.width, terrain.height);
    this.requestRender();
  }

  private addChunkSprite(layer: Container, canvas: HTMLCanvasElement, tileX: number, tileY: number, smooth: boolean): Texture {
    const source = new CanvasSource({
      resource: canvas,
      autoGenerateMipmaps: true,
      magFilter: smooth ? "linear" : "nearest",
      minFilter: "linear",
      mipmapFilter: "linear",
    });
    const texture = new Texture({ source });
    const sprite = new Sprite(texture);
    sprite.position.set(tileX * TILE_PX, tileY * TILE_PX);
    layer.addChild(sprite);
    return texture;
  }

  private createSeasonMask(terrain: TerrainView): void {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = terrain.height;
    const texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear" }) });
    const sprite = new Sprite(texture);
    sprite.width = terrain.width * TILE_PX;
    sprite.height = terrain.height * TILE_PX;
    this.world.addChildAt(sprite, this.world.getChildIndex(this.winterLayer) + 1);
    this.winterLayer.mask = sprite;
    this.winterLayer.visible = false;
    this.seasonCanvas = canvas;
    this.seasonTexture = texture;
    this.seasonSprite = sprite;
    this.seasonStep = -1;
  }

  private updateSeason(phase: number, stepsPerYear: number): void {
    const terrain = this.terrain;
    const canvas = this.seasonCanvas;
    if (!terrain || !canvas || !this.seasonTexture) return;
    const step = maskStep(phase, stepsPerYear);
    if (step === this.seasonStep) return;
    this.seasonStep = step;
    const weights = seasonMask(terrain.height, (row) => latitudeAt(terrain, row), phaseOfStep(step, stepsPerYear));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(1, terrain.height);
    let strongest = 0;
    weights.forEach((weight, row) => {
      image.data[row * 4] = weight;
      image.data[row * 4 + 1] = weight;
      image.data[row * 4 + 2] = weight;
      image.data[row * 4 + 3] = 255;
      strongest = Math.max(strongest, weight);
    });
    ctx.putImageData(image, 0, 0);
    this.seasonTexture.source.update();
    this.winterLayer.visible = strongest > 2;
    this.requestRender();
  }

  private createVeil(terrain: TerrainView): void {
    const canvas = document.createElement("canvas");
    canvas.width = terrain.width;
    canvas.height = terrain.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const image = ctx.createImageData(terrain.width, terrain.height);
    const r = (DEEP_OCEAN >> 16) & 0xff;
    const g = (DEEP_OCEAN >> 8) & 0xff;
    const b = DEEP_OCEAN & 0xff;
    for (let index = 0; index < terrain.width * terrain.height; index += 1) {
      image.data[index * 4] = r;
      image.data[index * 4 + 1] = g;
      image.data[index * 4 + 2] = b;
      image.data[index * 4 + 3] = VEIL_ALPHA;
    }
    ctx.putImageData(image, 0, 0);
    const texture = new Texture({ source: new CanvasSource({ resource: canvas, scaleMode: "linear" }) });
    const sprite = new Sprite(texture);
    sprite.scale.set(TILE_PX);
    this.world.addChildAt(sprite, this.world.getChildIndex(this.coast.world) + 1);
    this.veilMask = new Uint8Array(terrain.width * terrain.height);
    this.veilCanvas = canvas;
    this.veilImage = image;
    this.veilTexture = texture;
    this.veilSprite = sprite;
  }

  private updateVeil(frame: Frame): void {
    const terrain = this.terrain;
    const mask = this.veilMask;
    if (!terrain || !mask || !this.veilImage || !this.veilCanvas || !this.veilTexture) return;
    let changed = false;
    for (const citizen of frame.citizens) {
      if (revealAround(mask, terrain.width, terrain.height, citizen.x, citizen.y, VEIL_RADIUS)) changed = true;
    }
    for (const settlement of frame.settlements) {
      if (revealAround(mask, terrain.width, terrain.height, settlement.x, settlement.y, VEIL_RADIUS + 3)) changed = true;
    }
    if (!changed) return;
    const data = this.veilImage.data;
    for (let index = 0; index < mask.length; index += 1) data[index * 4 + 3] = mask[index] ? 0 : VEIL_ALPHA;
    this.veilCanvas.getContext("2d")?.putImageData(this.veilImage, 0, 0);
    this.veilTexture.source.update();
  }

  private onFrame(frame: Frame, state: StoreState): void {
    const now = performance.now();
    if (!this.earthAssetsRequested && state.smoothMap) this.requestEarthAssetsWhenIdle();
    if (this.smoothBuild && frame.tile_changes.length > 0) this.smoothBuild.painter.applyChanges(frame.tile_changes);
    if (this.painter && frame.tile_changes.length > 0) {
      const touched = this.painter.applyChanges(frame.tile_changes);
      for (const chunk of touched) {
        const index = this.painter.chunks.indexOf(chunk);
        this.chunkTextures[index]?.source.update();
        this.winterTextures[index]?.source.update();
      }
    }
    const era = eraOf(frame.stats.era);
    const signature = buildingsSignature(frame.buildings, era);
    if (signature !== this.lastBuildingsSignature) {
      this.lastBuildingsSignature = signature;
      drawBuildings(this.buildingLayer, frame.buildings, era, BUILDING_MIN_WORLD_PX);
      this.relayBeams = frame.stats.escape_rung >= RELAY_RUNG || frame.stats.technologies.includes("Radio") ? drawRelayBeams(this.relayLayer, frame.buildings) : 0;
      if (this.relayBeams === 0) this.relayLayer.clear();
    }
    this.lore.update(frame);
    this.saga.update(frame);
    this.realm.update(frame, now, this.wraps && this.terrain ? this.terrain.width : null);
    this.herds.update(frame.herds, frame.settlements, this.wraps && this.terrain ? this.terrain.width : null);
    this.citizens.update(frame.citizens, now, frame.houses ?? []);
    this.labels.setSettlements(frame.settlements);
    this.drawRelationsLayer(frame);
    this.drawTrade(frame, era);
    this.updateSeason(yearPhase(frame.season, frame.tick, TICKS_PER_YEAR), daysPerYear(TICKS_PER_YEAR));
    this.updateVeil(frame);
    this.updateWeather(frame);
    const directivesSignature = (frame.directives ?? []).map((entry) => `${entry.id}:${entry.status}:${entry.directive.type}`).join("|");
    if (directivesSignature !== this.lastDirectivesSignature) {
      this.lastDirectivesSignature = directivesSignature;
      this.drawDirectives();
    }
    if (!this.openedOnOrigin && frame.citizens.length > 0 && !state.titleOpen) {
      this.openedOnOrigin = true;
      this.flyToOrigin(false);
    }
    if (state.guideStep === "click" && this.effects.guideCitizen !== null && !frame.citizens.some((c) => c.id === this.effects.guideCitizen)) {
      this.updateGuideTarget(state);
    }
    this.requestRender();
  }

  private updateWeather(frame: Frame): void {
    const terrain = this.terrain;
    if (!terrain) return;
    const tier = zoomTier(TILE_PX * this.camera.zoom);
    if (tier === "far") {
      this.effects.setWeather("none", this.viewSize());
      return;
    }
    const view = this.viewSize();
    const centerTileX = wrapValue((view.width / 2 - this.camera.x) / this.camera.zoom / TILE_PX, terrain.width);
    const centerTileY = (view.height / 2 - this.camera.y) / this.camera.zoom / TILE_PX;
    let weather: string | undefined = frame.weather;
    const cells = frame.weather_cells;
    if (cells && cells.length === 24) {
      const column = Math.min(7, Math.max(0, Math.floor((centerTileX / terrain.width) * 8)));
      const row = Math.min(2, Math.max(0, Math.floor((centerTileY / terrain.height) * 3)));
      weather = cells[row * 8 + column] ?? weather;
    }
    this.effects.setWeather(weatherFx(weather), view);
  }

  private onFresh(state: StoreState): void {
    const now = performance.now();
    const playing = state.playing && state.mode === "local";
    for (const event of state.fresh.events) {
      if (event.kind === "AgentLeft" && event.citizens[0] !== undefined) this.effects.dropBubblesFor(event.citizens[0]);
    }
    for (const { event, tier } of tierEvents(state.fresh.shown)) {
      if ((event.kind === "AgentSaid" || (event.kind === "AgentsTalked" && /: ["“]/.test(event.text))) && event.citizens[0] !== undefined) {
        this.effects.addBubble(event.citizens[0], spokenText(event), now);
      }
      if (!effectAllowedAtSpeed(tier, state.speed, playing)) continue;
      if (!this.limiter.allow(now, tier)) continue;
      const focus = eventFocus(event, state.frame, this.terrain);
      this.effects.addPing(focus.x, focus.y, tier, now, this.reducedMotion);
    }
    this.requestRender();
  }

  private updateGuideTarget(state: StoreState): void {
    if (state.guideStep !== "click" || !state.frame || state.frame.citizens.length === 0) {
      this.effects.setGuideTarget(null);
      this.requestRender();
      return;
    }
    const view = this.viewSize();
    const centerX = (view.width / 2 - this.camera.x) / this.camera.zoom;
    const centerY = (view.height / 2 - this.camera.y) / this.camera.zoom;
    let best = state.frame.citizens[0]?.id ?? null;
    let bestDistance = Number.POSITIVE_INFINITY;
    const worldWidth = this.worldSize().width;
    for (const citizen of state.frame.citizens) {
      let dx = tileCenter(citizen.x) - centerX;
      if (this.wraps) dx -= Math.round(dx / worldWidth) * worldWidth;
      const distance = dx ** 2 + (tileCenter(citizen.y) - centerY) ** 2;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = citizen.id;
      }
    }
    this.effects.setGuideTarget(best);
    this.requestRender();
  }

  private drawTrade(frame: Frame, era: Era): void {
    const active = ERA_ORDER.indexOf(era) >= BRONZE_ERA_INDEX && frame.settlements.length > 1;
    const signature = active ? `on${relationsSignature(frame.settlements)}` : "off";
    if (signature === this.lastTradeSignature) return;
    this.lastTradeSignature = signature;
    if (active) drawTradeLines(this.tradeLayer, frame.settlements);
    else this.tradeLayer.clear();
  }

  private drawRelationsLayer(frame: Frame | null): void {
    const { relationsOverlay } = useCivStore.getState();
    const settlements = frame?.settlements ?? [];
    if (!relationsOverlay || settlements.length === 0) {
      if (this.lastRelationsSignature !== "off") this.relationLayer.clear();
      this.lastRelationsSignature = "off";
      return;
    }
    const signature = relationsSignature(settlements);
    if (signature === this.lastRelationsSignature) return;
    this.lastRelationsSignature = signature;
    drawRelations(this.relationLayer, settlements);
    this.requestRender();
  }

  private drawDirectives(): void {
    const graphics = this.directiveLayer;
    graphics.clear();
    const { frame, settleTarget } = useCivStore.getState();
    const targets: { x: number; y: number; pending: boolean }[] = [];
    for (const entry of (frame?.directives ?? []) as ActiveDirective[]) {
      if (entry.status === "Active" && entry.directive.type === "Settle") targets.push({ x: entry.directive.x, y: entry.directive.y, pending: false });
    }
    if (settleTarget) targets.push({ ...settleTarget, pending: true });
    for (const target of targets) {
      const baseX = target.x * TILE_PX + 2;
      const baseY = target.y * TILE_PX + TILE_PX - 1;
      graphics.moveTo(baseX, baseY).lineTo(baseX, baseY - 9).stroke({ width: 1, color: BUILDING_OUTLINE });
      graphics.poly([baseX, baseY - 9, baseX + 6, baseY - 7, baseX, baseY - 5]).fill({ color: TARGET_COLOR, alpha: target.pending ? 0.55 : 1 });
    }
    this.requestRender();
  }

  private pathDrawn = false;

  private drawPath(state: StoreState, now: number): void {
    const graphics = this.pathLayer;
    const detail: CitizenDetail | null = state.detail && state.detail.id === state.selectedId ? state.detail : null;
    if (!detail && !this.pathDrawn) return;
    graphics.clear();
    this.pathDrawn = false;
    if (!detail) return;
    const waypoints = (detail.path ?? []).map(pointOf);
    const target = detail.target ? pointOf(detail.target) : null;
    const last = waypoints[waypoints.length - 1];
    if (target && (!last || last.x !== target.x || last.y !== target.y)) waypoints.push(target);
    if (waypoints.length === 0) return;
    const start = this.citizens.positionOf(detail.id, now);
    if (!start) return;
    this.pathDrawn = true;
    graphics.moveTo(start.x, start.y);
    for (const point of waypoints) graphics.lineTo(tileCenter(point.x), tileCenter(point.y));
    graphics.stroke({ width: Math.max(1.2, 1.6 / this.camera.zoom), color: PATH_COLOR, alpha: 0.9 });
    const end = waypoints[waypoints.length - 1];
    if (end) graphics.rect(end.x * TILE_PX + 1, end.y * TILE_PX + 1, TILE_PX - 2, TILE_PX - 2).stroke({ width: 1, color: PATH_COLOR });
  }

  private drawOverlay(): void {
    const graphics = this.overlayLayer;
    graphics.clear();
    const tool = useCivStore.getState().tool;
    const tile = this.hoverTile;
    this.requestRender();
    if (!tool || !tile || !this.painter) return;
    if (tile.x < 0 || tile.y < 0 || tile.x >= this.painter.width || tile.y >= this.painter.height) return;
    if (tool === "Blight") {
      graphics
        .circle(tileCenter(tile.x), tileCenter(tile.y), BLIGHT_RADIUS_TILES * TILE_PX)
        .fill({ color: BLIGHT_COLOR, alpha: 0.12 })
        .stroke({ width: 1, color: BLIGHT_COLOR, alpha: 0.8 });
    }
    if (tool === "Meteor") {
      graphics.circle(tileCenter(tile.x), tileCenter(tile.y), TILE_PX * 2).stroke({ width: 1, color: BLIGHT_COLOR, alpha: 0.8 });
    }
    graphics.rect(tile.x * TILE_PX, tile.y * TILE_PX, TILE_PX, TILE_PX).fill({ color: TARGET_COLOR, alpha: 0.25 }).stroke({ width: 1, color: 0xffffff });
  }

  private worldSize(): { width: number; height: number } {
    return { width: (this.painter?.width ?? 1) * TILE_PX, height: (this.painter?.height ?? 1) * TILE_PX };
  }

  private applyCamera(camera: Camera): void {
    if (!Number.isFinite(camera.x) || !Number.isFinite(camera.y) || !(camera.zoom > 0) || !Number.isFinite(camera.zoom)) return;
    const clamped = this.painter ? coverClamp(camera, this.viewSize(), this.worldSize(), this.wraps) : camera;
    const zoomChanged = clamped.zoom !== this.camera.zoom;
    this.camera = { x: clamped.x, y: clamped.y, zoom: clamped.zoom };
    this.world.position.set(this.camera.x, this.camera.y);
    this.world.scale.set(this.camera.zoom);
    if (zoomChanged) {
      const frame = useCivStore.getState().frame;
      if (frame) this.updateWeather(frame);
    }
    this.requestRender();
    this.noteCameraMove();
  }

  private noteCameraMove(): void {
    const now = performance.now();
    if (this.cameraSettleTimer === null) {
      setCameraMoving(true);
      if (now - this.cameraStoreAt >= CAMERA_STORE_MAX_MS) this.cameraStoreAt = now;
    } else {
      clearTimeout(this.cameraSettleTimer);
    }
    this.cameraSettleTimer = setTimeout(() => this.settleCamera(), CAMERA_SETTLE_MS);
    if (now - this.cameraStoreAt >= CAMERA_STORE_MAX_MS) this.commitCamera(now);
    if (now - this.cameraEmitAt >= CAMERA_EMIT_MS) {
      this.cameraEmitAt = now;
      emitCameraMove(this.camera);
    } else if (this.cameraEmitTimer === null) {
      this.cameraEmitTimer = setTimeout(() => {
        this.cameraEmitTimer = null;
        if (this.destroyed) return;
        this.cameraEmitAt = performance.now();
        emitCameraMove(this.camera);
      }, CAMERA_EMIT_MS - (now - this.cameraEmitAt));
    }
  }

  private commitCamera(now: number): void {
    this.cameraStoreAt = now;
    if (!this.destroyed) useCivStore.getState().setCamera(this.camera);
  }

  private settleCamera(): void {
    this.cameraSettleTimer = null;
    if (this.destroyed) return;
    setCameraMoving(false);
    this.commitCamera(performance.now());
    emitCameraMove(this.camera);
    this.cameraEmitAt = performance.now();
    this.requestRender();
  }

  private measure(): ViewSize {
    return { width: this.host.clientWidth, height: this.host.clientHeight };
  }

  private hasArea(): boolean {
    return usableView(this.measure());
  }

  private viewSize(): ViewSize {
    return this.lastView;
  }

  private computeFitZoom(): number {
    return Math.max(0.05, fillZoom(this.viewSize(), this.worldSize(), this.wraps));
  }

  private fitTarget(): Camera {
    const { width, height } = this.viewSize();
    const world = this.worldSize();
    const zoom = this.computeFitZoom();
    const y = (height - world.height * zoom) / 2;
    if (!this.wraps) return { zoom, x: (width - world.width * zoom) / 2, y };
    const centerX = wrapValue((width / 2 - this.camera.x) / this.camera.zoom, world.width);
    return { zoom, x: width / 2 - centerX * zoom, y };
  }

  private moveCamera(requested: Camera, smooth: boolean): void {
    this.inertia = null;
    const target = this.wraps ? shortestWrapTarget(this.camera, requested, this.viewSize().width, this.worldSize().width) : requested;
    if (!smooth || this.reducedMotion) {
      this.tween = null;
      this.applyCamera(target);
      return;
    }
    this.tween = { from: { ...this.camera }, to: target, startedAt: performance.now(), durationMs: ERA_FOCUS_MS };
    this.requestRender();
  }

  private fitToView(smooth = false): void {
    if (!this.painter) return;
    this.fitZoom = this.computeFitZoom();
    useCivStore.getState().setFollowing(false);
    this.moveCamera(this.fitTarget(), smooth);
  }

  private flyToOrigin(smooth: boolean): void {
    const state = useCivStore.getState();
    if (!this.painter || !state.frame) return;
    const center = populationCenter(state.frame);
    if (!center) return;
    const { width, height } = this.viewSize();
    this.fitZoom = this.computeFitZoom();
    const zoom = Math.min(MAX_ZOOM, this.fitZoom * (this.terrain?.map === "Earth" ? ORIGIN_ZOOM_EARTH : ORIGIN_ZOOM_ISLAND));
    this.moveCamera({ zoom, x: width / 2 - tileCenter(center.x) * zoom, y: height / 2 - tileCenter(center.y) * zoom }, smooth);
  }

  private onResize(): void {
    if (this.destroyed) return;
    const next = this.measure();
    if (!usableView(next)) return;
    const resolution = Math.min(window.devicePixelRatio || 1, 2);
    const sizeChanged = next.width !== this.lastView.width || next.height !== this.lastView.height;
    const resolutionChanged = resolution !== this.app.renderer.resolution;
    if (!sizeChanged && !resolutionChanged && this.app.renderer.width === Math.round(next.width * resolution)) {
      this.requestRender();
      return;
    }
    if (resolutionChanged) this.app.renderer.resolution = resolution;
    this.app.renderer.resize(next.width, next.height);
    const previousView = this.lastView;
    const previousFit = this.fitZoom;
    this.lastView = next;
    if (this.painter) {
      this.fitZoom = this.computeFitZoom();
      const transform = (camera: Camera): Camera => resizeCamera(camera, previousView, next, previousFit, this.fitZoom);
      if (this.tween) this.tween = { ...this.tween, from: transform(this.tween.from), to: transform(this.tween.to) };
      this.applyCamera(transform(this.camera));
    }
    this.watchResolution();
    this.dirty = true;
    this.renderNow(performance.now());
  }

  private resolutionQuery: MediaQueryList | null = null;

  private readonly onResolutionChange = (): void => this.onResize();

  private watchResolution(): void {
    if (typeof window.matchMedia !== "function") return;
    const query = `(resolution: ${window.devicePixelRatio || 1}dppx)`;
    if (this.resolutionQuery?.media === query) return;
    this.resolutionQuery?.removeEventListener("change", this.onResolutionChange);
    this.resolutionQuery = window.matchMedia(query);
    this.resolutionQuery.addEventListener("change", this.onResolutionChange);
  }

  private zoomAt(screenX: number, screenY: number, factor: number): void {
    this.tween = null;
    const minZoom = this.fitZoom;
    const zoom = Math.min(MAX_ZOOM, Math.max(minZoom, this.camera.zoom * factor));
    const ratio = zoom / this.camera.zoom;
    this.applyCamera({ zoom, x: screenX - (screenX - this.camera.x) * ratio, y: screenY - (screenY - this.camera.y) * ratio });
  }

  private panBy(dx: number, dy: number): void {
    this.tween = null;
    markManualMove();
    if (useCivStore.getState().following) useCivStore.getState().setFollowing(false);
    this.applyCamera({ ...this.camera, x: this.camera.x + dx, y: this.camera.y + dy });
  }

  private focusTile(x: number, y: number, smooth = false, offsetX = 0, offsetY = 0, minTilePx: number | null = null): void {
    const { width, height } = this.viewSize();
    const wanted = Math.max(this.fitZoom * FOCUS_ZOOM_FACTOR, minTilePx === null ? 0 : minTilePx / TILE_PX);
    const zoom = Math.max(this.camera.zoom, Math.min(MAX_ZOOM, wanted));
    this.moveCamera({ zoom, x: width / 2 + offsetX - tileCenter(x) * zoom, y: height / 2 + offsetY - tileCenter(y) * zoom }, smooth);
  }

  private stepCamera(now: number): boolean {
    const tween = this.tween;
    if (tween) {
      const t = Math.min(1, (now - tween.startedAt) / tween.durationMs);
      const eased = easeInOutCubic(t);
      const zoomFrom = Math.log(tween.from.zoom);
      const zoomTo = Math.log(tween.to.zoom);
      this.applyCamera({
        zoom: Math.exp(zoomFrom + (zoomTo - zoomFrom) * eased),
        x: tween.from.x + (tween.to.x - tween.from.x) * eased,
        y: tween.from.y + (tween.to.y - tween.from.y) * eased,
      });
      if (t >= 1) this.tween = null;
      return true;
    }
    if (this.inertia) {
      const dt = Math.min(48, now - this.lastRenderAt || 16);
      const decay = Math.exp(-dt / INERTIA_DECAY_MS);
      this.inertia.vx *= decay;
      this.inertia.vy *= decay;
      if (Math.hypot(this.inertia.vx, this.inertia.vy) < INERTIA_MIN_SPEED) {
        this.inertia = null;
        return false;
      }
      this.applyCamera({ ...this.camera, x: this.camera.x + this.inertia.vx * dt, y: this.camera.y + this.inertia.vy * dt });
      return true;
    }
    const state = useCivStore.getState();
    if (state.following && state.selectedId !== null && !this.pointer?.dragging) {
      const position = this.citizens.positionOf(state.selectedId, now);
      if (!position) return false;
      const { width, height } = this.viewSize();
      const targetX = width / 2 - position.x * this.camera.zoom;
      const targetY = height / 2 - position.y * this.camera.zoom;
      const scaledWrap = this.scaledWrapWidth();
      let dx = targetX - this.camera.x;
      if (scaledWrap > 0) dx -= Math.round(dx / scaledWrap) * scaledWrap;
      const dy = targetY - this.camera.y;
      if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) return false;
      const ease = this.reducedMotion ? 1 : FOLLOW_EASE;
      this.applyCamera({ ...this.camera, x: this.camera.x + dx * ease, y: this.camera.y + dy * ease });
      return true;
    }
    return false;
  }

  private screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    const x = (screenX - this.camera.x) / this.camera.zoom;
    return { x: this.wraps ? wrapValue(x, this.worldSize().width) : x, y: (screenY - this.camera.y) / this.camera.zoom };
  }

  private screenToTile(screenX: number, screenY: number): { x: number; y: number } {
    const world = this.screenToWorld(screenX, screenY);
    return { x: Math.floor(world.x / TILE_PX), y: Math.floor(world.y / TILE_PX) };
  }

  private pickCitizen(screenX: number, screenY: number): number | null {
    const world = this.screenToWorld(screenX, screenY);
    return this.citizens.pick(world.x, world.y, this.camera.zoom, performance.now(), pickRadiusFor(this.lastPointerType, PICK_RADIUS_SCREEN_PX), this.wraps ? this.worldSize().width : 0);
  }

  private pickSettlement(screenX: number, screenY: number): number | null {
    const fromMarker = this.markers.pick(screenX, screenY);
    if (fromMarker !== null) return fromMarker;
    const fromLabel = this.labels.pickSettlement(screenX, screenY);
    if (fromLabel !== null) return fromLabel;
    const tile = this.screenToTile(screenX, screenY);
    const settlements = useCivStore.getState().frame?.settlements ?? [];
    for (const settlement of settlements) {
      if (Math.abs(settlement.x - tile.x) <= 1 && Math.abs(settlement.y - tile.y) <= 1) return settlement.id;
    }
    return null;
  }

  private localPoint(event: PointerEvent | WheelEvent | MouseEvent): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private updateCursor(tool: InfluenceTool | null): void {
    this.app.canvas.style.cursor = tool ? "crosshair" : this.hoverCitizen !== null ? "pointer" : "grab";
  }

  private pickOrganism(screenX: number, screenY: number): { x: number; y: number } | null {
    const world = this.screenToWorld(screenX, screenY);
    return this.origin.pick(world.x, world.y, Math.max(CELL_PX * 1.5, ORGANISM_PICK_SCREEN_PX / this.camera.zoom));
  }

  private handleOriginClick(screenX: number, screenY: number): void {
    const state = useCivStore.getState();
    const cell = this.pickOrganism(screenX, screenY);
    if (cell) {
      sim.inspectOrganism(cell.x, cell.y);
      return;
    }
    if (state.origin.panel !== null) state.setOriginPanel(null);
    else if (state.origin.selection !== null) sim.clearOrganism();
    else if (state.origin.speciesFocus !== null) state.focusSpecies(null);
  }

  private handleClick(screenX: number, screenY: number): void {
    const state = useCivStore.getState();
    if (state.origin.active) {
      this.handleOriginClick(screenX, screenY);
      return;
    }
    const tile = this.screenToTile(screenX, screenY);
    const citizenId = this.pickCitizen(screenX, screenY);
    if (state.tool && state.mode === "local") {
      if (!this.painter || tile.x < 0 || tile.y < 0 || tile.x >= this.painter.width || tile.y >= this.painter.height) return;
      if (sim.applyTool(state.tool, tile.x, tile.y, citizenId)) state.setTool(null);
      return;
    }
    if (citizenId !== null) {
      sim.select(citizenId);
      return;
    }
    const settlementId = this.pickSettlement(screenX, screenY);
    if (settlementId !== null) {
      state.selectSettlement(settlementId);
      return;
    }
    if (state.selectedId !== null) sim.select(null);
    if (state.selectedSettlement !== null) state.selectSettlement(null);
    if (state.hudPanel !== null) state.setHudPanel(null);
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.tween = null;
    this.inertia = null;
    this.lastPointerType = event.pointerType || "mouse";
    const point = this.localPoint(event);
    this.app.canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === "touch") {
      this.touches.set(event.pointerId, point);
      if (this.touches.size >= 2) {
        this.pinching = true;
        this.pointer = null;
        markManualMove();
        if (useCivStore.getState().following) useCivStore.getState().setFollowing(false);
        return;
      }
    }
    this.pointer = { id: event.pointerId, startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, lastAt: performance.now(), vx: 0, vy: 0, dragging: false };
  };

  private pinchMove(event: PointerEvent): boolean {
    if (!this.touches.has(event.pointerId)) return false;
    const point = this.localPoint(event);
    if (!this.pinching) {
      this.touches.set(event.pointerId, point);
      return false;
    }
    const ids = Array.from(this.touches.keys()).slice(0, 2);
    const [idA, idB] = ids as [number, number];
    const fromA = this.touches.get(idA) as ScreenPoint;
    const fromB = this.touches.get(idB) as ScreenPoint;
    this.touches.set(event.pointerId, point);
    const toA = this.touches.get(idA) as ScreenPoint;
    const toB = this.touches.get(idB) as ScreenPoint;
    this.applyCamera(applyPinch(this.camera, pinchStep(fromA, fromB, toA, toB), this.fitZoom, MAX_ZOOM));
    return true;
  }

  private releaseTouch(event: PointerEvent): boolean {
    if (!this.touches.delete(event.pointerId)) return false;
    if (!this.pinching) return false;
    if (this.touches.size === 0) {
      this.pinching = false;
      return true;
    }
    if (this.touches.size === 1) {
      const [id, point] = Array.from(this.touches.entries())[0] as [number, ScreenPoint];
      this.pinching = false;
      this.pointer = { id, startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, lastAt: performance.now(), vx: 0, vy: 0, dragging: true };
    }
    return true;
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.pinchMove(event)) return;
    const point = this.localPoint(event);
    const pointer = this.pointer;
    if (pointer && pointer.id === event.pointerId) {
      if (!pointer.dragging && Math.hypot(point.x - pointer.startX, point.y - pointer.startY) > DRAG_THRESHOLD_PX) {
        pointer.dragging = true;
        markManualMove();
        this.app.canvas.style.cursor = "grabbing";
        if (useCivStore.getState().following) useCivStore.getState().setFollowing(false);
      }
      if (pointer.dragging) {
        const now = performance.now();
        const dt = Math.max(1, now - pointer.lastAt);
        const dx = point.x - pointer.lastX;
        const dy = point.y - pointer.lastY;
        pointer.vx = pointer.vx * 0.6 + (dx / dt) * 0.4;
        pointer.vy = pointer.vy * 0.6 + (dy / dt) * 0.4;
        pointer.lastAt = now;
        this.applyCamera({ ...this.camera, x: this.camera.x + dx, y: this.camera.y + dy });
      }
      pointer.lastX = point.x;
      pointer.lastY = point.y;
      return;
    }
    const state = useCivStore.getState();
    if (state.tool) {
      const tile = this.screenToTile(point.x, point.y);
      if (!this.hoverTile || this.hoverTile.x !== tile.x || this.hoverTile.y !== tile.y) {
        this.hoverTile = tile;
        this.drawOverlay();
      }
    }
    if (state.origin.active) {
      const overOrganism = this.pickOrganism(point.x, point.y) !== null;
      if (overOrganism !== this.hoverOrganism) {
        this.hoverOrganism = overOrganism;
        this.app.canvas.style.cursor = overOrganism ? "pointer" : "grab";
      }
      return;
    }
    const hovered = this.pickCitizen(point.x, point.y);
    if (hovered !== this.hoverCitizen) {
      this.hoverCitizen = hovered;
      this.updateCursor(state.tool);
      this.requestRender();
    }
    const hoveredSettlement = hovered === null ? (this.markers.pick(point.x, point.y) ?? this.labels.pickSettlement(point.x, point.y)) : null;
    const herd = hovered === null && hoveredSettlement === null ? this.herds.pick(this.camera, point.x, point.y, this.scaledWrapWidth(), this.viewSize().width, zoomTier(TILE_PX * this.camera.zoom)) : null;
    if (this.herds.setHovered(herd)) this.requestRender();
    if (hoveredSettlement !== this.hoverSettlement) {
      this.hoverSettlement = hoveredSettlement;
      this.labels.setHovered(hoveredSettlement);
      this.requestRender();
    }
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.releaseTouch(event)) {
      if (this.app.canvas.hasPointerCapture(event.pointerId)) this.app.canvas.releasePointerCapture(event.pointerId);
      return;
    }
    const pointer = this.pointer;
    if (!pointer || pointer.id !== event.pointerId) return;
    this.pointer = null;
    if (this.app.canvas.hasPointerCapture(event.pointerId)) this.app.canvas.releasePointerCapture(event.pointerId);
    this.updateCursor(useCivStore.getState().tool);
    if (!pointer.dragging) {
      const point = this.localPoint(event);
      this.handleClick(point.x, point.y);
      return;
    }
    const idle = performance.now() - pointer.lastAt;
    if (!this.reducedMotion && idle < 80 && Math.hypot(pointer.vx, pointer.vy) > 0.15) {
      this.inertia = { vx: pointer.vx, vy: pointer.vy };
      this.requestRender();
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.touches.delete(event.pointerId);
    if (this.touches.size < 2) this.pinching = false;
    this.pointer = null;
    this.updateCursor(useCivStore.getState().tool);
  };

  private readonly onPointerLeave = (): void => {
    if (this.hoverTile) {
      this.hoverTile = null;
      this.drawOverlay();
    }
    if (this.hoverCitizen !== null) {
      this.hoverCitizen = null;
      this.requestRender();
    }
    if (this.hoverSettlement !== null) {
      this.hoverSettlement = null;
      this.labels.setHovered(null);
      this.requestRender();
    }
    if (this.herds.setHovered(null)) this.requestRender();
  };

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.inertia = null;
    markManualMove();
    const point = this.localPoint(event);
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    this.zoomAt(point.x, point.y, Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0015)));
  };

  private bindPointer(): void {
    const canvas = this.app.canvas;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerCancel);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  private unbindPointer(): void {
    const canvas = this.app.canvas;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerCancel);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.removeEventListener("wheel", this.onWheel);
  }
}

if (import.meta.hot) {
  import.meta.hot.accept(() => {
    window.location.reload();
  });
}

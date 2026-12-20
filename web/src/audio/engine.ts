import { mapApi } from "../map/mapApi";
import { TILE_PX } from "../map/palette";
import { partOfDay } from "../sim/time";
import { useCivStore } from "../store";
import { ambienceFor, biomeAt, createCueLimiter, cueAllowedAtSpeed, cueForEvent, type AmbienceParams, type SoundCue } from "./mapping";

export interface SoundHandle {
  dispose(): void;
  setVolume(value: number): void;
}

const DEFAULT_VOLUME = 0.6;
const AMBIENCE_REFRESH_MS = 1000;
const BIRD_TICK_MS = 250;
const RAMP_SECONDS = 0.8;
const MAX_CUES_PER_BATCH = 3;
const NOISE_SECONDS = 2;
const WAVE_RATE_HZ = 0.11;
const CHIME_PARTIALS: readonly { ratio: number; gain: number }[] = [
  { ratio: 1, gain: 1 },
  { ratio: 2.76, gain: 0.45 },
  { ratio: 5.4, gain: 0.2 },
];
const CHIME_NOTES: readonly number[] = [660, 740, 880, 990];

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  const scope = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

function noiseBuffer(context: AudioContext): AudioBuffer {
  const length = Math.floor(context.sampleRate * NOISE_SECONDS);
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let index = 0; index < length; index += 1) data[index] = Math.random() * 2 - 1;
  return buffer;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function hudBusy(): boolean {
  const state = useCivStore.getState();
  return state.labOpen || state.storyOpen || state.tabletopOpen || state.titleOpen;
}

function hidden(): boolean {
  return typeof document !== "undefined" && document.hidden;
}

class SoundEngine implements SoundHandle {
  private readonly context: AudioContext;
  private readonly master: GainNode;
  private readonly ambienceBus: GainNode;
  private readonly cueBus: GainNode;
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly windFilter: BiquadFilterNode;
  private readonly windGain: GainNode;
  private readonly wavesGain: GainNode;
  private readonly wavesDepth: GainNode;
  private readonly rainGain: GainNode;
  private readonly noise: AudioBuffer;
  private readonly limiter = createCueLimiter();
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private readonly unsubscribe: () => void;
  private ambience: AmbienceParams = { windGain: 0, windCutoff: 800, birdsPerMinute: 0, wavesGain: 0, rainGain: 0 };
  private disposed = false;
  private chimeIndex = 0;

  constructor(context: AudioContext) {
    this.context = context;
    this.noise = noiseBuffer(context);
    this.master = context.createGain();
    this.master.gain.value = DEFAULT_VOLUME;
    this.master.connect(context.destination);
    this.ambienceBus = context.createGain();
    this.ambienceBus.connect(this.master);
    this.cueBus = context.createGain();
    this.cueBus.connect(this.master);

    this.windFilter = context.createBiquadFilter();
    this.windFilter.type = "lowpass";
    this.windFilter.frequency.value = 800;
    this.windGain = context.createGain();
    this.windGain.gain.value = 0;
    this.loopNoise().connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.ambienceBus);

    const wavesFilter = context.createBiquadFilter();
    wavesFilter.type = "lowpass";
    wavesFilter.frequency.value = 420;
    this.wavesGain = context.createGain();
    this.wavesGain.gain.value = 0;
    this.wavesDepth = context.createGain();
    this.wavesDepth.gain.value = 0;
    const wavesLfo = context.createOscillator();
    wavesLfo.frequency.value = WAVE_RATE_HZ;
    wavesLfo.connect(this.wavesDepth);
    this.wavesDepth.connect(this.wavesGain.gain);
    wavesLfo.start();
    this.sources.push(wavesLfo);
    this.loopNoise().connect(wavesFilter);
    wavesFilter.connect(this.wavesGain);
    this.wavesGain.connect(this.ambienceBus);

    const rainFilter = context.createBiquadFilter();
    rainFilter.type = "highpass";
    rainFilter.frequency.value = 2200;
    this.rainGain = context.createGain();
    this.rainGain.gain.value = 0;
    this.loopNoise().connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.ambienceBus);

    this.refreshAmbience();
    this.timers.push(setInterval(() => this.refreshAmbience(), AMBIENCE_REFRESH_MS));
    this.timers.push(setInterval(() => this.maybeBird(), BIRD_TICK_MS));
    this.unsubscribe = useCivStore.subscribe((state, previous) => {
      if (state.fresh.nonce === previous.fresh.nonce || state.fresh.events.length === 0) return;
      this.onFresh(state.fresh.events, state.mode === "local" ? state.speed : 1);
    });
  }

  private loopNoise(): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.loopStart = Math.random() * (NOISE_SECONDS - 0.5);
    source.start(0, Math.random() * NOISE_SECONDS);
    this.sources.push(source);
    return source;
  }

  private ramp(param: AudioParam, value: number): void {
    param.setTargetAtTime(value, this.context.currentTime, RAMP_SECONDS / 3);
  }

  private refreshAmbience(): void {
    if (this.disposed) return;
    const state = useCivStore.getState();
    const frame = state.frame;
    const params = ambienceFor({
      biome: biomeAt(state.terrain, state.camera, mapApi.viewSize(), TILE_PX),
      season: frame ? String(frame.local_season ?? frame.season) : null,
      weather: frame ? String(frame.weather) : null,
      night: frame ? partOfDay(frame.tick) === "night" : false,
    });
    this.ambience = params;
    const quiet = hidden() || state.tabletopOpen;
    this.ramp(this.ambienceBus.gain, quiet ? 0 : 1);
    this.ramp(this.windGain.gain, params.windGain);
    this.ramp(this.windFilter.frequency, params.windCutoff);
    this.ramp(this.wavesGain.gain, params.wavesGain / 2);
    this.ramp(this.wavesDepth.gain, params.wavesGain / 2);
    this.ramp(this.rainGain.gain, params.rainGain);
  }

  private maybeBird(): void {
    if (this.disposed || hidden()) return;
    const chance = (this.ambience.birdsPerMinute / 60) * (BIRD_TICK_MS / 1000);
    if (Math.random() >= chance) return;
    const chirps = 1 + Math.floor(Math.random() * 3);
    const base = 2200 + Math.random() * 1800;
    let at = this.context.currentTime + 0.02;
    for (let index = 0; index < chirps; index += 1) {
      this.chirp(at, base * (0.9 + Math.random() * 0.25));
      at += 0.09 + Math.random() * 0.08;
    }
  }

  private chirp(at: number, frequency: number): void {
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * (1.2 + Math.random() * 0.3), at + 0.06);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.035, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
    oscillator.connect(gain);
    gain.connect(this.ambienceBus);
    oscillator.start(at);
    oscillator.stop(at + 0.1);
  }

  private onFresh(events: readonly { kind: string }[], speed: number): void {
    if (this.disposed || hidden() || hudBusy()) return;
    let played = 0;
    for (const event of events) {
      if (played >= MAX_CUES_PER_BATCH) break;
      const cue = cueForEvent(event.kind);
      if (!cue || !cueAllowedAtSpeed(event.kind, cue, speed)) continue;
      if (!this.limiter.allow(performance.now())) break;
      this.play(cue, this.context.currentTime + played * 0.12);
      played += 1;
    }
  }

  private play(cue: SoundCue, at: number): void {
    if (cue === "drum") this.drum(at);
    else this.chime(at, cue === "deepChime" ? 220 : (CHIME_NOTES[this.chimeIndex++ % CHIME_NOTES.length] as number));
  }

  private chime(at: number, base: number): void {
    const decay = base < 400 ? 2.8 : 1.6;
    for (const partial of CHIME_PARTIALS) {
      const oscillator = this.context.createOscillator();
      const gain = this.context.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = base * partial.ratio;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.09 * partial.gain, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + decay / partial.ratio + 0.2);
      oscillator.connect(gain);
      gain.connect(this.cueBus);
      oscillator.start(at);
      oscillator.stop(at + decay + 0.3);
    }
  }

  private drum(at: number): void {
    const oscillator = this.context.createOscillator();
    const gain = this.context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(95, at);
    oscillator.frequency.exponentialRampToValueAtTime(42, at + 0.45);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.45, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    oscillator.connect(gain);
    gain.connect(this.cueBus);
    oscillator.start(at);
    oscillator.stop(at + 1);
    const thump = this.context.createBufferSource();
    thump.buffer = this.noise;
    const thumpFilter = this.context.createBiquadFilter();
    thumpFilter.type = "lowpass";
    thumpFilter.frequency.value = 180;
    const thumpGain = this.context.createGain();
    thumpGain.gain.setValueAtTime(0.25, at);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
    thump.connect(thumpFilter);
    thumpFilter.connect(thumpGain);
    thumpGain.connect(this.cueBus);
    thump.start(at, Math.random());
    thump.stop(at + 0.15);
  }

  setVolume(value: number): void {
    if (this.disposed) return;
    this.ramp(this.master.gain, clamp01(value));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribe();
    for (const timer of this.timers) clearInterval(timer);
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        continue;
      }
    }
    this.master.disconnect();
    void this.context.close().catch(() => undefined);
  }
}

const SILENT: SoundHandle = { dispose: () => undefined, setVolume: () => undefined };

export function startSound(): SoundHandle {
  const Ctor = audioContextCtor();
  if (!Ctor) return SILENT;
  const context = new Ctor();
  if (context.state === "suspended") void context.resume().catch(() => undefined);
  return new SoundEngine(context);
}

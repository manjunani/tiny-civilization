import type { CivModule } from "../sim/civModule";
import type { StoryMainToWorker, StoryWorkerToMain } from "./contract";
import { answerStoryRequest, createStorySource, type StorySource, type StoryWorld } from "./source";

export class StoryRunner {
  private source: StorySource | null = null;
  private pending: Promise<StorySource> | null = null;

  constructor(
    private readonly civ: CivModule,
    private readonly world: StoryWorld,
    private readonly post: (message: StoryWorkerToMain) => void,
  ) {}

  private async ready(): Promise<StorySource> {
    if (this.source) return this.source;
    this.pending ??= createStorySource(this.civ, this.world);
    try {
      this.source = await this.pending;
      return this.source;
    } finally {
      this.pending = null;
    }
  }

  async handle(message: StoryMainToWorker): Promise<void> {
    let preview = this.source?.preview ?? false;
    try {
      const source = await this.ready();
      preview = source.preview;
      const result = answerStoryRequest(source, message.request);
      this.post({ type: "story", requestId: message.requestId, preview, result, error: null });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.post({ type: "story", requestId: message.requestId, preview, result: null, error: reason });
    }
  }
}

export function storyUnavailable(message: StoryMainToWorker, reason: string): StoryWorkerToMain {
  return { type: "story", requestId: message.requestId, preview: false, result: null, error: reason };
}

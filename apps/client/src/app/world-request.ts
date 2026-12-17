import type { PlayerView } from '@btb/protocol';

/** The network response must still belong to this exact projected view.
 * A return to the same location after a departure starts a fresh request. */
export class WorldRequest {
  private key: string | undefined;
  private generation = 0;
  begin(view: PlayerView | undefined, token: string | undefined) {
    const key =
      view && token
        ? JSON.stringify([
            token,
            view.sessionId,
            view.location.id,
            view.location.map.regions.map((r) => r.id).sort(),
            view.objects.map((o) => o.id).sort(),
          ])
        : undefined;
    if (key === this.key) return;
    this.key = key;
    const sequence = ++this.generation;
    return { current: () => sequence === this.generation, load: !!key };
  }
}

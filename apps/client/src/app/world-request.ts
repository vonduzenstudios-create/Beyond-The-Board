import type { PlayerView } from '@btb/protocol';

/** The network response must still belong to this exact projected view.
 * A return to the same location after a departure starts a fresh request. */
export class WorldRequest {
  private key: string | undefined;
  private generation = 0;
  private previous: PlayerView | undefined;
  private token: string | undefined;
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
    const before = this.previous;
    const expansion = !!(
      view &&
      token &&
      token === this.token &&
      before &&
      before.sessionId === view.sessionId &&
      before.location.id === view.location.id &&
      before.location.map.regions.every((old) =>
        view.location.map.regions.some((r) => r.id === old.id),
      ) &&
      before.objects.every((old) => view.objects.some((o) => o.id === old.id))
    );
    this.previous = view;
    this.token = token;
    this.key = key;
    const sequence = ++this.generation;
    return { expansion, current: () => sequence === this.generation, load: !!key };
  }
}

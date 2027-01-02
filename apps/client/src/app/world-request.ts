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
    if (key === this.key) {
      // Focus can change with no new geometry or permissions. Carry that
      // character into the next crossing without invalidating this request.
      this.previous = view;
      return;
    }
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
    const crossing = !!(
      before &&
      view &&
      token &&
      token === this.token &&
      before.sessionId === view.sessionId &&
      before.location.id !== view.location.id &&
      before.you?.characterIds[0] &&
      view.you?.characterIds[0] === before.you.characterIds[0]
    );
    this.previous = view;
    this.token = token;
    this.key = key;
    const sequence = ++this.generation;
    const current = () => sequence === this.generation;
    const location = key ? view?.location.id : undefined;
    // Only an uninstalled response belongs to this request. Never
    // release the active projection during an expansion.
    function keepOrDispose(pack: { manifest: { locationId: string }; dispose?(): void }) {
      if (current() && location === pack.manifest.locationId) return true;
      pack.dispose?.();
      return false;
    }
    return { expansion, crossing, current, keepOrDispose, load: !!key };
  }
}

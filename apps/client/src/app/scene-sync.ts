import type { ContentBundle, Figure } from '@btb/content';
import type { TabletopScene } from '@btb/rendering';
import type { GameClient, ViewUpdate } from '../net/game-client';

/**
 * A plain, featureless miniature for a creature the view does not identify: one that is disguised
 * from this player (ADR 0024, R5) carries no template, so its figure must not say what it is.
 */
const UNKNOWN_FIGURE: Figure = {
  build: 'average',
  heightMeters: 1.6,
  outfit: 'robe',
  ears: 'round',
  palette: { primary: '#6b6b6b', secondary: '#575757', accent: '#8a8a8a', skin: '#9a9a9a' },
  accessories: [],
  effects: [],
};

/**
 * Keeps the 3D scene in step with the player's view: rebuilds the map only when discovery changes
 * it, adds and removes miniatures, animates committed moves, and seats the chosen GM.
 */
export function syncSceneWithView(
  scene: TabletopScene,
  client: GameClient,
  content: ContentBundle,
): () => void {
  let mapSignature = '';
  let gmId: string | null | undefined;
  const figureFor = (templateId: string | undefined) =>
    templateId === undefined
      ? UNKNOWN_FIGURE
      : (content.creatures.get(templateId)?.miniature ?? UNKNOWN_FIGURE);

  return client.onUpdate((update: ViewUpdate) => {
    const { view, events, snapshot } = update;
    const signature = `${view.location.id}|${view.location.map.rows.join('')}|${view.location.map.walls.length}`;
    if (signature !== mapSignature) {
      scene.board.setMap(view.location.map);
      mapSignature = signature;
    }
    if (view.gameMasterId !== gmId) {
      gmId = view.gameMasterId;
      scene.gmSeat.setFigure(
        gmId ? (content.gameMasters.get(gmId)?.presentation.figure ?? null) : null,
      );
    }
    scene.board.syncCreatures(view.creatures, figureFor);
    if (snapshot) {
      for (const creature of view.creatures) scene.board.snapCreature(creature);
      return;
    }
    for (const event of events) {
      if (event.type !== 'CreatureMoved') continue;
      const final = view.creatures.find((c) => c.entityId === event.payload.entityId);
      if (final) scene.board.playMove(event.payload.entityId, event.payload.path, final);
    }
  });
}

import type { ContentBundle } from '@btb/content';
import type { TabletopScene } from '@btb/rendering';
import type { GameClient, ViewUpdate } from '../net/game-client';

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
  const figureFor = (templateId: string) => content.creatures.get(templateId)?.miniature;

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

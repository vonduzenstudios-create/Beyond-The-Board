import type { ContentBundle, Figure } from '@btb/content';
import type { CreatureView } from '@btb/protocol';
import type { TabletopScene } from '@btb/rendering';
import type { GameClient, ViewUpdate } from '../net/game-client';

/**
 * A plain, featureless miniature for a creature the view does not identify: one that is disguised
 * from this player (ADR 0024, R5) carries no miniature, so its figure must not say what it is.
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
 * it, adds and removes miniatures, animates committed moves, draws the doors and features the
 * player can see (swinging a door only once the session has changed it), and seats the chosen GM. Miniatures
 * come from the view, never from bundled adventure content (ADR 0024 §6); `gameMasters` are the
 * public GM profiles.
 */
export function syncSceneWithView(
  scene: TabletopScene,
  client: GameClient,
  gameMasters: ContentBundle['gameMasters'],
  options: { readonly onRevealed?: (() => void) | undefined } = {},
): () => void {
  let mapSignature = '';
  let revealedSignature = '';
  let gmId: string | null | undefined;
  const figureFor = (creature: CreatureView): Figure => creature.miniature ?? UNKNOWN_FIGURE;

  return client.onUpdate((update: ViewUpdate) => {
    const { view, events, snapshot } = update;
    const signature = `${view.sessionId}|${view.location.id}|${view.location.map.rows.join('')}|${view.location.map.walls.length}|${view.location.map.difficultTerrain?.join(';') ?? ''}|${view.location.map.halfCover?.join(';') ?? ''}|${view.location.map.threeQuartersCover?.join(';') ?? ''}`;
    if (signature !== mapSignature) {
      scene.board.setMap(view.location.map);
      mapSignature = signature;
      // A door opening changes the walls; only newly revealed floor is worth re-framing for.
      const revealed = `${view.location.id}|${view.location.map.rows.join('')}`;
      if (revealed !== revealedSignature) {
        revealedSignature = revealed;
        options.onRevealed?.();
      }
    }
    if (view.gameMasterId !== gmId) {
      gmId = view.gameMasterId;
      scene.setGameMaster(
        gmId ?? null,
        gmId ? (gameMasters.get(gmId)?.presentation.figure ?? null) : null,
      );
    }
    scene.board.syncCreatures(view.creatures, figureFor);
    if (snapshot || update.focusChanged) {
      for (const creature of view.creatures) scene.board.snapCreature(creature);
      scene.board.syncObjects(view.objects, false);
      scene.worldPresentation?.sync(view);
      return;
    }
    const world = scene.worldPresentation;
    const previousFloor = world?.activeSceneId;
    for (const event of events) {
      if (event.type !== 'CreatureMoved') continue;
      const final = view.creatures.find((c) => c.entityId === event.payload.entityId);
      if (final) scene.board.playMove(event.payload.entityId, event.payload.path, final);
    }
    // After the moves: a door opened at the end of an approach swings once the walker arrives.
    scene.board.syncObjects(view.objects, true);
    // Pack models suppress board markers after those markers have been created.
    world?.sync(view);
    if (previousFloor && world?.activeSceneId !== previousFloor) {
      for (const creature of view.creatures) scene.board.snapCreature(creature);
    }
  });
}

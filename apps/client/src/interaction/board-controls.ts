import type { BoardIntent } from '@btb/input';
import { DEFAULT_BOARD_TRANSFORM, type BoardView } from '@btb/rendering';

/** Applies a player's board rotate / zoom / slide intents to their personal board transform. */
export function applyBoardIntent(board: BoardView, intent: BoardIntent): void {
  const current = board.getTransform();
  switch (intent.kind) {
    case 'rotate':
      board.setTransform({ ...current, yaw: current.yaw + intent.radians });
      return;
    case 'zoom':
      board.setTransform({ ...current, zoom: current.zoom * intent.factor });
      return;
    case 'pan':
      board.setTransform({
        ...current,
        offsetX: current.offsetX + intent.dx,
        offsetZ: current.offsetZ + intent.dz,
      });
      return;
    case 'reset':
      board.setTransform(DEFAULT_BOARD_TRANSFORM);
      return;
  }
}

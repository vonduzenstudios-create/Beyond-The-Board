export { createRenderer, desktopPixelRatio } from './renderer';
export { createSharedMaterials, type SharedMaterials } from './materials';
export { TabletopScene, PLAYER_SEAT, DESKTOP_VIEW } from './tabletop-scene';
export { TABLE } from './scene/table';
export { BoardView, type BoardPick } from './board/board-view';
export { doorEdgeOf, DoorView, FeatureView, type ObjectHighlight } from './board/object-view';
export {
  clampBoardTransform,
  DEFAULT_BOARD_TRANSFORM,
  fitToTableScale,
  MAX_ZOOM,
  MIN_ZOOM,
  type BoardTransform,
} from './board/board-transform';
export {
  buildFigure,
  standingEyeHeight,
  type BuiltFigure,
  type FigurePose,
} from './figures/figure-builder';
export { PerfMonitor, type PerfSnapshot } from './perf/perf-monitor';
export { enabledSceneObjects } from './perf/scene-objects';
export { XrSessionController, type XrAvailability } from './xr/xr-session';
export { cellCenterMeters, metersToCell, positionToMeters } from './coords';
export { WorldPresentation, type LoadedWorldPack } from './world/world-presentation';
export {
  mapFixtures,
  separate,
  fitStandingPoint,
  WALK_RADIUS,
  type WalkFixture,
} from './world/walk-fixtures';
export { REVEAL_SECONDS } from './world/portal-glass';
export { loadWorldAssets, loadWorldPack, worldPackBase } from './world/world-pack-loader';

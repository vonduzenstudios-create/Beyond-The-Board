/**
 * A player's personal view of the board on the table: rotation, zoom and position. Local to each
 * client and never sent to the session (PROJECT_VISION.md §10). Values are clamped so the board
 * stays on the table.
 */
export interface BoardTransform {
  /** Rotation about the vertical axis, radians. */
  readonly yaw: number;
  /** Multiplier on the fit-to-table scale. */
  readonly zoom: number;
  /** Offset across the table surface, meters. */
  readonly offsetX: number;
  readonly offsetZ: number;
}

export const DEFAULT_BOARD_TRANSFORM: BoardTransform = { yaw: 0, zoom: 1, offsetX: 0, offsetZ: 0 };
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 4;

export function clampBoardTransform(
  transform: BoardTransform,
  limits: { halfLength: number; halfWidth: number },
): BoardTransform {
  const clamp = (value: number, min: number, max: number): number =>
    Math.min(max, Math.max(min, value));
  const fullTurn = Math.PI * 2;
  return {
    yaw: ((transform.yaw % fullTurn) + fullTurn) % fullTurn,
    zoom: clamp(transform.zoom, MIN_ZOOM, MAX_ZOOM),
    offsetX: clamp(transform.offsetX, -limits.halfLength, limits.halfLength),
    offsetZ: clamp(transform.offsetZ, -limits.halfWidth, limits.halfWidth),
  };
}

/** Uniform scale that fits a map of the given size (meters) inside the playing surface. */
export function fitToTableScale(
  mapLength: number,
  mapWidth: number,
  tableLength: number,
  tableWidth: number,
  margin = 0.85,
): number {
  if (mapLength <= 0 || mapWidth <= 0) return 1 / 60;
  return Math.min((tableLength * margin) / mapLength, (tableWidth * margin) / mapWidth);
}

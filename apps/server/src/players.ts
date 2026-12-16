import { partyCharacterIds, type Adventure } from '@btb/content';
import type { PlayerSetup } from '@btb/session';

/**
 * The players for a new game of an adventure (R7). Players configured with characters keep them;
 * a host configured with none plays every party character nobody else was given. Other players
 * with none watch.
 */
export function playersFor(adventure: Adventure, specs: readonly PlayerSetup[]): PlayerSetup[] {
  const given = new Set(specs.flatMap((player) => player.characterIds));
  const rest = partyCharacterIds(adventure).filter((id) => !given.has(id));
  return specs.map((player) =>
    player.isHost && player.characterIds.length === 0 ? { ...player, characterIds: rest } : player,
  );
}

/**
 * Why a game with these players cannot be played, if it cannot: someone must control a party
 * character. `createInitialState` checks the rest (each character exists, is party, and has one
 * controller); a session of observers alone is valid there but not a game anyone can play.
 */
export function unplayableReason(
  adventure: Adventure,
  players: readonly PlayerSetup[],
): string | undefined {
  const party = new Set(partyCharacterIds(adventure));
  if (party.size === 0) return `adventure "${adventure.id}" has no party characters`;
  if (!players.some((player) => player.characterIds.some((id) => party.has(id)))) {
    return `no player controls a party character of adventure "${adventure.id}"`;
  }
  return undefined;
}

import type { GameEvent } from '@btb/protocol';
import type { SessionState } from './state';

/**
 * Applies a committed event to state. Pure and total: every event type has exactly one case, and
 * the same events always produce the same state (replays and tests rely on this).
 */
export function applyEvent(state: SessionState, event: GameEvent): SessionState {
  const next: SessionState = { ...state, lastSeq: event.seq };
  switch (event.type) {
    case 'GameMasterSelected':
      return { ...next, gameMasterId: event.payload.gameMasterId };
    case 'CampaignSettingsChanged':
      return { ...next, campaignOverrides: { ...event.payload.overrides } };
    case 'CreatureMoved': {
      const creature = state.creatures[event.payload.entityId];
      if (!creature)
        throw new Error(`CreatureMoved for unknown creature ${event.payload.entityId}`);
      return {
        ...next,
        creatures: {
          ...state.creatures,
          [creature.entityId]: { ...creature, position: event.payload.to },
        },
      };
    }
    case 'RegionsRevealed': {
      const { locationId, regionIds } = event.payload;
      const known = new Set(state.partyKnowledge.revealedRegions[locationId] ?? []);
      for (const id of regionIds) known.add(id);
      return {
        ...next,
        partyKnowledge: {
          ...state.partyKnowledge,
          revealedRegions: {
            ...state.partyKnowledge.revealedRegions,
            [locationId]: [...known].sort(),
          },
        },
      };
    }
  }
}

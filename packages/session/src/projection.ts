import { DEFAULT_CAMPAIGN_SETTINGS, resolveCampaignSettings } from '@btb/rules';
import type { CreatureView, GameEvent, PlayerSummary, PlayerView } from '@btb/protocol';
import { canSee, type RecordedEvent } from './audience';
import { isCreatureVisibleToParty, partyMapView } from './knowledge';
import type { PlayerRecord, SessionState } from './state';
import { findGameMaster, requireLocation, requireTemplate, type SessionWorld } from './world';

function summarize(player: PlayerRecord): PlayerSummary {
  return {
    playerId: player.playerId,
    displayName: player.displayName,
    isHost: player.isHost,
    characterIds: [...player.characterIds],
  };
}

/** The location a player is looking at: where their first character is, else the start. */
function focusLocationId(world: SessionWorld, state: SessionState, player: PlayerRecord): string {
  for (const id of player.characterIds) {
    const creature = state.creatures[id];
    if (creature) return creature.locationId;
  }
  return world.adventure.startLocationId;
}

/**
 * Builds everything one player may know. This is the only path from authoritative state to a
 * client; anything not copied here (RNG, secret regions, unseen creatures) cannot leak.
 */
export function projectForPlayer(
  world: SessionWorld,
  state: SessionState,
  playerId: string,
): PlayerView {
  const player = state.players[playerId];
  if (!player) throw new Error(`Unknown player "${playerId}"`);
  const locationId = focusLocationId(world, state, player);
  const location = requireLocation(world, locationId);
  const gm = findGameMaster(world, state.gameMasterId);

  const creatures: CreatureView[] = Object.values(state.creatures)
    .filter(
      (creature) =>
        creature.locationId === locationId && isCreatureVisibleToParty(world, state, creature),
    )
    .sort((a, b) => a.entityId.localeCompare(b.entityId))
    .map((creature) => {
      const template = requireTemplate(world, creature.templateId);
      return {
        entityId: creature.entityId,
        templateId: creature.templateId,
        name: template.name,
        faction: creature.faction,
        size: template.size,
        speedFeet: template.speedFeet,
        position: { ...creature.position },
        controlledBy: creature.controlledBy,
      };
    });

  return {
    seq: state.lastSeq,
    sessionId: state.sessionId,
    adventureId: state.adventureId,
    you: summarize(player),
    players: Object.values(state.players)
      .sort((a, b) => a.playerId.localeCompare(b.playerId))
      .map(summarize),
    gameMasterId: state.gameMasterId,
    campaignSettings: {
      effective: resolveCampaignSettings(
        gm?.defaultCampaignSettings ?? DEFAULT_CAMPAIGN_SETTINGS,
        state.campaignOverrides,
      ),
      overrides: { ...state.campaignOverrides },
    },
    location: {
      id: locationId,
      name: location.definition.name,
      map: partyMapView(world, state, locationId),
    },
    creatures,
  };
}

/**
 * The subset of recorded events a player may receive. Command ids are scoped to their issuer and
 * GM command ids are derived from adjudications, so `causedBy` is kept only on events caused by
 * the recipient's own commands.
 */
export function eventsVisibleTo(events: readonly RecordedEvent[], playerId: string): GameEvent[] {
  return events
    .filter((recorded) => canSee(recorded.audience, playerId))
    .map(({ event, issuer }) => {
      if (issuer.kind === 'player' && issuer.playerId === playerId) return event;
      const { causedBy: _causedBy, ...rest } = event;
      return rest as GameEvent;
    });
}

import { expendedOf, limitOf, resourceLabel, resourceLimitsOf, resourceName } from '../resources';
import { accept, reject, type CommandDefinition } from './types';

/**
 * A player records what their own character has spent, or corrects it (C5b, ADR 0032): honor
 * system, like manual dice. The amount is checked against the derived limit only; nothing is cast
 * or rested and no GM is involved. Free: allowed at any time, even while the GM is adjudicating,
 * and never queued. The whole table sees the correction (shared storytelling).
 */
export const correctCharacterResource: CommandDefinition<'CorrectCharacterResource'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players keep track of their characters.',
  handle: ({ world, state, issuer }, command) => {
    const { characterId, resource, expended } = command.payload;
    const character = state.creatures[characterId];
    if (!character) return reject('unknown-target', `No character "${characterId}".`);
    if (issuer.kind !== 'player' || character.controlledBy !== issuer.playerId) {
      return reject('not-authorized', 'You can only keep track of your own characters.');
    }
    const limits = resourceLimitsOf(world, character);
    if (!limits) {
      return reject('unknown-target', 'This character has no Hit Points, slots or uses to track.');
    }
    const maximum = limitOf(limits, resource);
    if (maximum === undefined) {
      return reject(
        'unknown-target',
        resource.kind === 'spell-slot'
          ? `This character has no level ${resource.level} spell slots.`
          : `This character has no ${resourceName(limits, resource)} to track.`,
      );
    }
    if (expended > maximum) {
      return reject(
        'out-of-bounds',
        resource.kind === 'hit-points'
          ? `Hit Points cannot go below 0 (the maximum is ${maximum}).`
          : `Only ${maximum} ${resourceName(limits, resource)} to spend.`,
      );
    }
    const from = expendedOf(character.expended, resource);
    const temporary = resource.kind === 'hit-points' ? resource.temporary : undefined;
    if (temporary) {
      if (character.faction !== 'party' || character.familiarOf)
        return reject('not-authorized', 'Only party characters track temporary HP.');
      if (temporary.from !== (character.temporaryHp ?? 0) || temporary.priorLoss !== from)
        return reject(
          'not-now',
          'Hit Points changed. Check the current values before trying again.',
        );
      // A replacement preserves real HP. Simultaneous HP loss must use up the pool first.
      if (
        temporary.damage
          ? temporary.to > temporary.from ||
            expended < from ||
            (expended > from && temporary.to !== 0)
          : expended !== from
      )
        return reject('out-of-bounds', 'Spend temporary HP before losing Hit Points.');
    }
    if (from === expended && temporary?.from === temporary?.to)
      return reject('no-change', 'That is already recorded.');
    return accept({
      type: 'CharacterResourceCorrected',
      payload: {
        characterId,
        resource,
        label: resourceLabel(limits, resource),
        from,
        to: expended,
        maximum,
      },
      audience: { kind: 'party' },
    });
  },
};

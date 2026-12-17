import { eligibleCharacterTemplates } from '@btb/content';
import { TERMS } from '@btb/core';
import { accept, reject, type CommandDefinition } from './types';

/**
 * A player chooses which eligible character plays their own party slot (slice S3). The adventure
 * opts in by listing options on the slot; the authored character stays the default. Only before
 * play begins: once the first GM is chosen the party is introduced, and the choice is fixed for
 * the rest of the session (saves and reloads keep it, as the creature's template).
 */
export const chooseCharacter: CommandDefinition<'ChooseCharacter'> = {
  issuers: { player: 'any' },
  notPermitted: 'Only players choose their characters.',
  handle: ({ world, state, issuer }, command) => {
    const { characterId, templateId } = command.payload;
    const character = state.creatures[characterId];
    const placement = world.adventure.placements.find((p) => p.entityId === characterId);
    if (!character || !placement || character.faction !== 'party') {
      return reject('unknown-target', `No party character "${characterId}".`);
    }
    if (issuer.kind !== 'player' || character.controlledBy !== issuer.playerId) {
      return reject('not-authorized', 'You can only choose your own character.');
    }
    if (state.gameMasterId !== null) {
      return reject(
        'not-now',
        `Characters are chosen before the ${TERMS.gameMaster} begins; this game has started.`,
      );
    }
    const eligible = eligibleCharacterTemplates(placement);
    if (eligible.length < 2) {
      return reject('not-authorized', 'This adventure has no other characters to choose from.');
    }
    if (!eligible.includes(templateId) || !world.content.creatures.has(templateId)) {
      return reject('not-authorized', 'That character cannot be played in this adventure.');
    }
    if (character.templateId === templateId) {
      return reject('no-change', 'That character is already chosen.');
    }
    return accept({
      type: 'CharacterChosen',
      payload: { characterId, templateId, previousTemplateId: character.templateId },
      audience: { kind: 'everyone' },
    });
  },
};

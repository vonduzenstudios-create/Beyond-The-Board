import { loadContent, type ContentBundle, type RawContent } from '@btb/content';
import {
  adventureData,
  classFiles,
  creatureData,
  originFiles,
  rawContent,
} from '@btb/content/testing';
import { PlayerViewSchema, type Command } from '@btb/protocol';
import { describe, expect, it } from 'vitest';
import {
  createGameSession,
  createInitialState,
  createSaveFile,
  createWorld,
  playerIssuer,
  restoreSession,
} from '../src';
import greatsword from '../../../content/items/greatsword.json';
import longbow from '../../../content/items/longbow.json';
import longsword from '../../../content/items/longsword.json';
import { selectGm } from './helpers';

/**
 * Slice S3: an adventure opts in to character choice per party slot; each player chooses their
 * own slot's character before play begins, the session checks eligibility, and the choice is kept
 * as the creature's template through saves and reloads.
 */

type Placement = Record<string, unknown>;

function raw(change: (placements: Placement[]) => Placement[] = optIn): RawContent {
  const base = rawContent();
  const adventure = adventureData({ schemaVersion: 2 });
  return {
    ...base,
    creatures: [
      ...base.creatures,
      { path: 'creatures/scout.json', data: creatureData('scout', { name: 'Scout' }) },
      {
        path: 'creatures/squire.json',
        data: creatureData('squire', { name: 'Squire', size: 'small' }),
      },
      { path: 'creatures/ogre.json', data: creatureData('ogre', { size: 'large' }) },
    ],
    adventures: [
      {
        path: 'adventures/test/adventure.json',
        data: { ...adventure, placements: change(adventure.placements as Placement[]) },
      },
    ],
  };
}

/** hero-1 may be played as the scout or the squire; hero-2 keeps its authored character. */
function optIn(placements: Placement[]): Placement[] {
  return placements.map((placement) =>
    placement.entityId === 'hero-1'
      ? { ...placement, characterOptions: ['scout', 'squire'] }
      : placement,
  );
}

function content(change?: (placements: Placement[]) => Placement[]): ContentBundle {
  const result = loadContent(raw(change));
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  return result.bundle;
}

function problems(change: (placements: Placement[]) => Placement[]): string {
  const result = loadContent(raw(change));
  return result.ok ? '' : result.problems.map((p) => p.message).join('\n');
}

function session(bundle = content()) {
  const world = createWorld(bundle, 'test-dungeon');
  return createGameSession(
    world,
    createInitialState(world, {
      sessionId: 'session-1',
      seed: 1,
      players: [
        { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero-1'] },
        { playerId: 'guest', displayName: 'Guest', characterIds: ['hero-2'] },
      ],
    }),
    [],
    undefined,
    { assertInvariants: true },
  );
}

let counter = 0;
function choose(characterId: string, templateId: string): Command {
  counter += 1;
  return { id: `choose-${counter}`, type: 'ChooseCharacter', payload: { characterId, templateId } };
}

const rejection = (result: ReturnType<ReturnType<typeof session>['submit']>) =>
  result.outcome === 'rejected' ? result.rejection.code : result.outcome;

describe('character options in content', () => {
  it('accepts options on a party slot of a version 2 adventure', () => {
    expect(problems(optIn)).toBe('');
  });

  it('refuses options that are not public characters fitting the slot', () => {
    const on = (entityId: string, options: string[]) => (placements: Placement[]) =>
      placements.map((p) => (p.entityId === entityId ? { ...p, characterOptions: options } : p));
    expect(problems(on('guard', ['scout']))).toContain('only party characters can be chosen');
    expect(problems(on('hero-1', ['nobody']))).toContain('unknown template "nobody"');
    expect(problems(on('hero-1', ['brute']))).toContain('"brute" is a monster, not a character');
    expect(problems(on('hero-1', ['ogre']))).toContain('does not fit the slot');
    expect(problems(on('hero-1', ['scout', 'scout']))).toContain('"scout" is offered twice');
    expect(problems(on('hero-1', ['hero']))).toContain('"hero" is offered twice');
  });

  it('needs schema version 2', () => {
    const result = loadContent({
      ...raw(),
      adventures: [
        {
          path: 'adventures/test/adventure.json',
          data: { ...(raw().adventures[0]!.data as object), schemaVersion: 1 },
        },
      ],
    });
    expect(result.ok ? '' : result.problems.map((p) => p.message).join()).toContain(
      'character options need schemaVersion 2',
    );
  });

  it('refuses a private option, since the client shows the card from public content', () => {
    const base = raw();
    const result = loadContent({
      ...base,
      creatures: base.creatures.map((file) =>
        file.path === 'creatures/scout.json' ? { ...file, origin: 'private' as const } : file,
      ),
      adventures: base.adventures.map((file) => ({ ...file, origin: 'private' as const })),
    });
    expect(result.ok ? '' : result.problems.map((p) => p.message).join()).toContain(
      'offers private creature "scout"',
    );
  });
});

describe('choosing a character before play', () => {
  it('lists the choice in the owner’s view only, default first', () => {
    const game = session();
    const host = PlayerViewSchema.parse(game.projectFor('host'));
    expect(host.characterChoices).toEqual([
      { characterId: 'hero-1', templateId: 'hero', options: ['hero', 'scout', 'squire'] },
    ]);
    expect(game.projectFor('guest').characterChoices).toEqual([]);
  });

  it('swaps the template in place and tells everyone', () => {
    const game = session();
    const before = game.getState().creatures['hero-1']!;
    const result = game.submit(playerIssuer('host'), choose('hero-1', 'squire'), 0);
    expect(result.outcome).toBe('accepted');
    expect(result.outcome === 'accepted' && result.events.map((e) => e.event)).toMatchObject([
      {
        type: 'CharacterChosen',
        payload: { characterId: 'hero-1', templateId: 'squire', previousTemplateId: 'hero' },
      },
    ]);
    const after = game.getState().creatures['hero-1']!;
    expect(after.templateId).toBe('squire');
    expect(after.position).toEqual(before.position);
    expect(after.rev).toBe(before.rev + 1);
    const guestView = game.projectFor('guest');
    expect(guestView.creatures.find((c) => c.entityId === 'hero-1')).toMatchObject({
      templateId: 'squire',
      name: 'Squire',
      size: 'small',
    });
    expect(game.projectFor('host').characterChoices[0]?.templateId).toBe('squire');
    // Back to the authored character is a choice too.
    expect(game.submit(playerIssuer('host'), choose('hero-1', 'hero'), 0).outcome).toBe('accepted');
  });

  it('refuses another player’s slot, ineligible templates, slots without options and no change', () => {
    const game = session();
    expect(rejection(game.submit(playerIssuer('guest'), choose('hero-1', 'scout'), 0))).toBe(
      'not-authorized',
    );
    expect(rejection(game.submit(playerIssuer('host'), choose('hero-1', 'brute'), 0))).toBe(
      'not-authorized',
    );
    expect(rejection(game.submit(playerIssuer('host'), choose('hero-1', 'ogre'), 0))).toBe(
      'not-authorized',
    );
    expect(rejection(game.submit(playerIssuer('guest'), choose('hero-2', 'scout'), 0))).toBe(
      'not-authorized',
    );
    expect(rejection(game.submit(playerIssuer('host'), choose('guard', 'scout'), 0))).toBe(
      'unknown-target',
    );
    expect(rejection(game.submit(playerIssuer('host'), choose('hero-1', 'hero'), 0))).toBe(
      'no-change',
    );
    expect(game.getState().creatures['hero-1']!.templateId).toBe('hero');
  });

  it('is fixed once play begins', () => {
    const game = session();
    game.submit(playerIssuer('host'), choose('hero-1', 'scout'), 0);
    game.submit(playerIssuer('host'), selectGm('alpha'), 0);
    expect(rejection(game.submit(playerIssuer('host'), choose('hero-1', 'squire'), 0))).toBe(
      'not-now',
    );
    expect(game.projectFor('host').characterChoices).toEqual([]);
    expect(game.getState().creatures['hero-1']!.templateId).toBe('scout');
  });

  it('survives save and restore, and a save naming an ineligible template is refused', () => {
    const bundle = content();
    const game = session(bundle);
    game.submit(playerIssuer('host'), choose('hero-1', 'squire'), 0);
    game.submit(playerIssuer('host'), selectGm('alpha'), 0);
    const save = JSON.parse(JSON.stringify(createSaveFile(game))) as ReturnType<
      typeof createSaveFile
    >;
    const restored = restoreSession(save, bundle);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.session.getState()).toEqual(game.getState());
    expect(restored.session.getState().creatures['hero-1']!.templateId).toBe('squire');
    expect(restored.session.projectFor('host')).toEqual(game.projectFor('host'));

    const tampered = JSON.parse(JSON.stringify(save)) as typeof save;
    tampered.state.creatures['hero-1']!.templateId = 'brute';
    const refused = restoreSession(tampered, bundle);
    expect(refused.ok).toBe(false);
    expect(!refused.ok && refused.problems.join()).toContain('its placement does not allow');
  });

  it('offers nothing where the adventure does not opt in', () => {
    const plain = loadContent(rawContent());
    if (!plain.ok) throw new Error('fixture');
    const game = session(plain.bundle);
    expect(game.projectFor('host').characterChoices).toEqual([]);
    expect(rejection(game.submit(playerIssuer('host'), choose('hero-1', 'brute'), 0))).toBe(
      'not-authorized',
    );
  });
});

/** A level 1 Soldier Human Fighter: Con 13 + 1 = 14 (+2), Hit Points 10 + 2 = 12 (pp. 22, 46). */
function fighterData(id: string): Record<string, unknown> {
  return creatureData(id, {
    abilities: {
      strength: 15,
      dexterity: 14,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'fighter', level: 1 }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { strength: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'fighter.skills': ['acrobatics', 'survival'],
        'fighter.fighting-style': 'defense',
        'fighter.weapon-mastery': ['longsword', 'greatsword', 'longbow'],
      },
    },
  });
}

describe('choosing after recording spent resources (ADR 0032)', () => {
  function builtContent(): ContentBundle {
    const base = raw();
    const origins = originFiles();
    const classes = classFiles();
    const result = loadContent({
      ...base,
      creatures: base.creatures.map((file) =>
        file.path === 'creatures/hero.json'
          ? { ...file, data: fighterData('hero') }
          : file.path === 'creatures/scout.json'
            ? { ...file, data: fighterData('scout') }
            : file,
      ),
      backgrounds: origins.backgrounds,
      feats: [...origins.feats, ...classes.feats],
      species: origins.species,
      spells: origins.spells,
      classes: classes.classes,
      subclasses: classes.subclasses,
      items: [greatsword, longbow, longsword].map((data) => ({
        path: `items/${data.id}.json`,
        data,
      })),
    });
    if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
    return result.bundle;
  }

  it('clears what the previous character spent, and the save restores', () => {
    const bundle = builtContent();
    const game = session(bundle);
    counter += 1;
    const spent = game.submit(
      playerIssuer('host'),
      {
        id: `hp-${counter}`,
        type: 'CorrectCharacterResource',
        payload: { characterId: 'hero-1', resource: { kind: 'hit-points' }, expended: 5 },
      },
      0,
    );
    expect(spent.outcome).toBe('accepted');
    expect(game.getState().creatures['hero-1']!.expended?.hitPointsLost).toBe(5);

    expect(game.submit(playerIssuer('host'), choose('hero-1', 'scout'), 0).outcome).toBe(
      'accepted',
    );
    expect(game.getState().creatures['hero-1']!.expended).toBeUndefined();
    expect(game.projectFor('host').creatures.find((c) => c.entityId === 'hero-1')?.expended).toBe(
      undefined,
    );

    const restored = restoreSession(JSON.parse(JSON.stringify(createSaveFile(game))), bundle);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.session.getState().creatures['hero-1']).toEqual(
      game.getState().creatures['hero-1'],
    );
  });
});

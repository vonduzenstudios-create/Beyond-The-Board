import type { RawContent, RawContentFile } from '../src';
import acolyte from '../../../content/backgrounds/acolyte.json';
import criminal from '../../../content/backgrounds/criminal.json';
import sage from '../../../content/backgrounds/sage.json';
import soldier from '../../../content/backgrounds/soldier.json';
import alert from '../../../content/feats/alert.json';
import magicInitiate from '../../../content/feats/magic-initiate.json';
import savageAttacker from '../../../content/feats/savage-attacker.json';
import skilled from '../../../content/feats/skilled.json';
import dragonborn from '../../../content/species/dragonborn.json';
import dwarf from '../../../content/species/dwarf.json';
import elf from '../../../content/species/elf.json';
import gnome from '../../../content/species/gnome.json';
import goliath from '../../../content/species/goliath.json';
import halfling from '../../../content/species/halfling.json';
import human from '../../../content/species/human.json';
import orc from '../../../content/species/orc.json';
import tiefling from '../../../content/species/tiefling.json';
import fighter from '../../../content/classes/fighter.json';
import warlock from './warlock.json';
import sorcerer from './sorcerer.json';
import draconic from './draconic-sorcery.json';
import paladin from './paladin.json';
import devotion from './oath-of-devotion.json';
import bard from './bard.json';
import lore from './lore.json';
import ranger from './ranger.json';
import hunter from './hunter.json';
import fiend from './fiend.json';
import barbarian from './barbarian.json';
import berserker from './berserker.json';
import rogue from '../../../content/classes/rogue.json';
import cleric from '../../../content/classes/cleric.json';
import wizard from '../../../content/classes/wizard.json';
import lifeDomain from '../../../content/subclasses/life-domain.json';
import evoker from '../../../content/subclasses/evoker.json';
import champion from '../../../content/subclasses/champion.json';
import thief from '../../../content/subclasses/thief.json';
import abilityScoreImprovement from '../../../content/feats/ability-score-improvement.json';
import grappler from '../../../content/feats/grappler.json';
import archery from '../../../content/feats/archery.json';
import defense from '../../../content/feats/defense.json';
import greatWeaponFighting from '../../../content/feats/great-weapon-fighting.json';
import twoWeaponFighting from '../../../content/feats/two-weapon-fighting.json';
import { spellFiles } from './spell-fixtures';

// Exposed as @btb/content/testing so other packages' tests share one fixture world.

/** A complete, valid GM profile for tests; override fields to make it invalid. */
export function gmProfileData(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: id[0]?.toUpperCase() + id.slice(1),
    title: 'The Tester',
    archetype: 'test',
    isDefault: false,
    summary: 'A test GM.',
    personality: 'Methodical.',
    narrativeStyle: 'Plain.',
    recommendedFor: 'Automated tests.',
    temperament: 'Calm.',
    attitudeTowardPlayers: 'Neutral.',
    preferredPacing: 'Quick.',
    dialogueMannerisms: ['Speaks plainly.'],
    successInterpretation: 'It works.',
    failureInterpretation: 'It does not.',
    campaignIntroduction: 'Hello.',
    behavior: ['Follows the rules.'],
    traits: {
      rulesStrictness: 50,
      ruleOfCool: 50,
      humor: 50,
      improvisation: 50,
      narrativeDetail: 50,
      dramaticIntensity: 50,
      playerGuidance: 50,
    },
    defaultCampaignSettings: {
      rulesLeniency: 'balanced',
      difficulty: 'normal',
      narrativeTone: 'balanced',
      verbosity: 'normal',
      lethality: 'standard',
      ruleTransparency: 'partial',
      dcVisibility: 'gm-discretion',
    },
    allowedRulingCategories: ['npc-attitude'],
    voice: { voiceRef: `voice-${id}`, description: 'Even.' },
    presentation: {
      portraitId: `portrait-${id}`,
      avatarId: `gm-${id}`,
      figure: {
        build: 'average',
        heightMeters: 1.8,
        outfit: 'robe',
        palette: { primary: '#112233', secondary: '#445566', accent: '#778899', skin: '#aabbcc' },
      },
    },
    exampleDialogue: ['One.', 'Two.'],
    exampleRulings: [{ scenarioId: 'test-scenario', ruling: 'Roll.' }],
    ...overrides,
  };
}

export function creatureData(
  id: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: id,
    kind: 'character',
    provenance: 'homebrew',
    size: 'medium',
    speedFeet: 30,
    description: 'Test creature.',
    miniature: {
      build: 'average',
      heightMeters: 1.7,
      outfit: 'tunic',
      palette: { primary: '#112233', secondary: '#445566', accent: '#778899', skin: '#aabbcc' },
    },
    ...overrides,
  };
}

/**
 *   0123456789A
 * 0 ###########
 * 1 #AAAA#CCCC#
 * 2 #AAAABCCCC#   B is a one-cell doorway region between A and C
 * 3 #AAAA#CCCC#
 * 4 ######SS###   S is a secret vault behind a secret door below C(6,3)
 * 5 ######SS###
 */
export function adventureData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: 'test-dungeon',
    title: 'Test Dungeon',
    summary: 'Fixture.',
    provenance: 'homebrew',
    startLocationId: 'cave',
    locations: [
      {
        id: 'cave',
        name: 'Cave',
        map: {
          layout: [
            '###########',
            '#AAAA#CCCC#',
            '#AAAABCCCC#',
            '#AAAA#CCCC#',
            '######SS###',
            '######SS###',
          ],
          regions: {
            A: { id: 'hall', name: 'Hall' },
            B: { id: 'arch', name: 'Arch' },
            C: { id: 'den', name: 'Den' },
            S: { id: 'vault', name: 'Vault', secret: true },
          },
          edges: [
            {
              between: [
                [4, 2],
                [5, 2],
              ],
              kind: 'doorway',
            },
            {
              between: [
                [5, 2],
                [6, 2],
              ],
              kind: 'doorway',
            },
            {
              between: [
                [6, 3],
                [6, 4],
              ],
              kind: 'secret-door',
            },
          ],
        },
      },
    ],
    placements: [
      {
        entityId: 'hero-1',
        templateId: 'hero',
        locationId: 'cave',
        cell: [1, 1],
        faction: 'party',
      },
      {
        entityId: 'hero-2',
        templateId: 'hero',
        locationId: 'cave',
        cell: [2, 1],
        faction: 'party',
      },
      {
        entityId: 'guard',
        templateId: 'hero',
        locationId: 'cave',
        cell: [4, 3],
        faction: 'neutral',
        npc: {
          attitude: 'indifferent',
          description: 'A bored guard.',
          gmNotes: 'Secretly owes the goblin money.',
          knows: ['vault-door'],
        },
      },
      {
        entityId: 'goblin',
        templateId: 'brute',
        locationId: 'cave',
        cell: [8, 2],
        faction: 'hostile',
      },
      {
        entityId: 'lurker',
        templateId: 'brute',
        locationId: 'cave',
        cell: [7, 5],
        faction: 'hostile',
      },
    ],
    objective: { text: 'Open the chest.', completeWhen: { objectId: 'chest', states: ['open'] } },
    objects: [
      {
        id: 'gate',
        name: 'Gate',
        description: 'An iron gate between the arch and the den.',
        locationId: 'cave',
        place: {
          kind: 'door',
          between: [
            [5, 2],
            [6, 2],
          ],
        },
        state: 'open',
      },
      {
        id: 'chest',
        name: 'Chest',
        description: 'A locked chest.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [6, 5] },
        state: 'locked',
      },
    ],
    secrets: [
      {
        id: 'vault-door',
        name: 'Vault door',
        kind: 'secret-door',
        locationId: 'cave',
        between: [
          [6, 3],
          [6, 4],
        ],
        revealsRegions: ['vault'],
        discoverableFrom: ['den'],
        clue: 'A door hides in the den floor.',
        gmNotes: 'DC 12 Investigation.',
      },
      {
        id: 'guard-debt',
        name: 'Guard debt',
        kind: 'lore',
        locationId: 'cave',
        discoverableFrom: ['hall'],
        clue: 'The guard owes the goblin money.',
        gmNotes: 'Insight DC 12.',
      },
    ],
    gmBriefing: 'Fixture briefing.',
    ...overrides,
  };
}

export function rawContent(): RawContent {
  return {
    gameMasters: [
      {
        path: 'gm/alpha.json',
        data: gmProfileData('alpha', {
          isDefault: true,
          allowedRulingCategories: [
            'npc-attitude',
            'discovery',
            'environment',
            'temporary-effect',
            'rename-entity',
            'promise',
            'narrative-event',
          ],
        }),
      },
      {
        path: 'gm/beta.json',
        data: gmProfileData('beta', {
          defaultCampaignSettings: {
            rulesLeniency: 'strict',
            difficulty: 'hard',
            narrativeTone: 'dark',
            verbosity: 'concise',
            lethality: 'hardcore',
            ruleTransparency: 'hidden',
            dcVisibility: 'always-hidden',
          },
        }),
      },
    ],
    comparisonScenarios: [
      {
        path: 'gm/scenarios/test.json',
        data: { schemaVersion: 1, id: 'test-scenario', title: 'Test', situation: 'Something odd.' },
      },
    ],
    creatures: [
      {
        path: 'creatures/hero.json',
        data: creatureData('hero', {
          abilities: {
            strength: 14,
            dexterity: 12,
            constitution: 12,
            intelligence: 10,
            wisdom: 10,
            charisma: 16,
          },
          proficiencyBonus: 2,
          skillProficiencies: ['persuasion', 'investigation'],
        }),
      },
      { path: 'creatures/brute.json', data: creatureData('brute', { kind: 'monster' }) },
    ],
    adventures: [{ path: 'adventures/test/adventure.json', data: adventureData() }],
  };
}

/**
 * Authored interactions on the fixture cave (ADR 0024, R3), neutral and generic: a jammed winch
 * with two authored ways to free it (oil it, no roll; force it, a Strength check that can break
 * it), a strongbox picked with thieves' tools, a guard who can be bribed, something to hear in the
 * den, and a loose stone (a hidden container) with a coin inside.
 *
 *   0123456789A
 * 0 ###########
 * 1 #12..#CCCC#   1, 2: hero-1 and hero-2
 * 2 #..W.BCCCC#   W: winch (3,2)
 * 3 #LX.G#CCCC#   L: loose stone with the coin (1,3), hidden; X: strongbox (2,3); G: the guard
 */
export function interactionAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = adventureData();
  return adventureData({
    schemaVersion: 2,
    objects: [
      ...(base['objects'] as unknown[]),
      {
        id: 'winch',
        name: 'Winch',
        description: 'A rusted winch bolted to the floor.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [3, 2] },
        state: 'closed',
        aliases: ['crank'],
      },
      {
        id: 'strongbox',
        name: 'Strongbox',
        description: 'An iron strongbox with a stiff lock.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [2, 3] },
        state: 'locked',
      },
      {
        id: 'loose-stone',
        name: 'Loose stone',
        description: 'A flagstone that sits a little proud of the others.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [1, 3] },
        state: 'closed',
        concealedBy: 'stone-cache',
      },
      {
        id: 'coin',
        name: 'Old coin',
        description: 'A tarnished coin.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [1, 3] },
        state: 'closed',
        portable: true,
        inside: 'loose-stone',
      },
    ],
    secrets: [
      ...(base['secrets'] as unknown[]),
      {
        id: 'stone-cache',
        name: 'Loose stone',
        kind: 'hidden-object',
        locationId: 'cave',
        discoverableFrom: ['hall'],
        clue: 'One flagstone in the corner sits a little proud, with a gap beneath it.',
        gmNotes: 'DC 13 Investigation finds it.',
      },
    ],
    state: [
      {
        id: 'winch',
        label: 'Winch',
        values: ['jammed', 'freed', 'broken'],
        initial: 'jammed',
        visibility: 'party',
        setBy: 'authored',
      },
    ],
    interactions: [
      {
        id: 'oil-winch',
        on: { object: 'winch' },
        label: 'Oil the jammed winch',
        words: ['oil'],
        requires: { 'state-is': ['winch', 'jammed'] },
        purpose: 'operate',
        resolution: 'no-roll',
        success: [{ category: 'set-state', id: 'winch', value: 'freed' }],
        text: { success: 'The oil soaks in and the winch turns freely.' },
        provenance: 'homebrew',
      },
      {
        id: 'force-winch',
        on: { object: 'winch' },
        label: 'Force the jammed winch',
        words: ['force', 'heave', 'wrench'],
        requires: { 'state-is': ['winch', 'jammed'] },
        purpose: 'force',
        resolution: { check: { ability: 'strength', skill: 'athletics', dc: 14 } },
        success: [{ category: 'set-state', id: 'winch', value: 'freed' }],
        failure: [{ category: 'set-state', id: 'winch', value: 'broken' }],
        text: {
          success: 'The winch groans and gives way.',
          failure: 'SECRET-FAILURE-TEXT: something inside the winch snaps.',
        },
        provenance: 'homebrew',
      },
      {
        id: 'pick-strongbox',
        on: { object: 'strongbox' },
        label: 'Pick the strongbox lock',
        words: ['pick'],
        requires: { 'object-state': ['strongbox', 'locked'] },
        purpose: 'operate',
        resolution: {
          check: { ability: 'dexterity', skill: 'sleight-of-hand', tool: 'thieves-tools', dc: 15 },
        },
        success: [{ category: 'environment', objectId: 'strongbox', state: 'closed' }],
        text: { success: 'The lock clicks.' },
        provenance: 'homebrew',
      },
      {
        id: 'bribe-guard',
        on: { npc: 'guard' },
        label: 'Bribe the guard',
        words: ['bribe'],
        requires: { 'attitude-at-least': ['guard', 'indifferent'] },
        purpose: 'converse',
        resolution: { check: { ability: 'charisma', skill: 'persuasion', dc: 12 } },
        success: [{ category: 'npc-attitude', npcId: 'guard', attitude: 'friendly' }],
        provenance: 'homebrew',
      },
      {
        id: 'open-cache',
        on: { object: 'loose-stone' },
        label: 'Lift the loose stone',
        words: ['lift', 'prise'],
        requires: { 'object-state': ['loose-stone', 'closed'] },
        purpose: 'operate',
        resolution: 'no-roll',
        success: [{ category: 'environment', objectId: 'loose-stone', state: 'open' }],
        text: { success: 'The stone comes up; something glints in the hollow beneath.' },
        provenance: 'homebrew',
      },
      {
        id: 'listen-den',
        on: { room: { locationId: 'cave', regionId: 'den' } },
        label: 'Listen at the den floor',
        words: ['listen'],
        resolution: 'no-roll',
        success: [
          {
            category: 'narrative-event',
            text: 'Water drips somewhere below the den.',
            subjectIds: [],
          },
        ],
        provenance: 'homebrew',
      },
    ],
    ...overrides,
  });
}

/** Fixture content with the interaction adventure, and a hero proficient with thieves' tools. */
export function interactionRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = rawContent();
  return {
    ...raw,
    creatures: raw.creatures.map((file) =>
      file.path === 'creatures/hero.json'
        ? {
            ...file,
            data: {
              ...(file.data as Record<string, unknown>),
              skillProficiencies: ['persuasion', 'investigation', 'sleight-of-hand'],
              toolProficiencies: ['thieves-tools'],
            },
          }
        : file,
    ),
    adventures: [
      { path: 'adventures/test/adventure.json', data: interactionAdventureData(overrides) },
    ],
  };
}

/**
 * Custody and departure on the interaction cave (R8 engine fixes), neutral and generic: a ledger
 * page lies in the locked strongbox, and what it says is lore found on the page (`foundOn`), read
 * by whoever holds or reaches it; the guard keeps the strongbox key and leaves for good once
 * dismissed (`departsWhen`).
 */
export function custodyAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = interactionAdventureData();
  return interactionAdventureData({
    placements: (base['placements'] as Record<string, unknown>[]).map((placement) =>
      placement['entityId'] === 'guard'
        ? { ...placement, departsWhen: { 'state-is': ['guard-post', 'dismissed'] } }
        : placement,
    ),
    objects: [
      ...(base['objects'] as Record<string, unknown>[]).map((object) =>
        object['id'] === 'strongbox' ? { ...object, keyHolders: ['guard'] } : object,
      ),
      {
        id: 'ledger-page',
        name: 'Ledger page',
        description: 'A folded page torn from a ledger.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [2, 3] },
        state: 'closed',
        portable: true,
        inside: 'strongbox',
      },
    ],
    secrets: [
      ...(base['secrets'] as unknown[]),
      {
        id: 'page-entry',
        name: 'Ledger entry',
        kind: 'lore',
        locationId: 'cave',
        foundOn: 'ledger-page',
        clue: 'The page records a payment to the goblin.',
        gmNotes: 'Read by whoever holds the page.',
      },
    ],
    state: [
      ...(base['state'] as unknown[]),
      {
        id: 'guard-post',
        label: 'Guard',
        values: ['posted', 'dismissed'],
        initial: 'posted',
        visibility: 'gm',
        setBy: 'authored',
      },
    ],
    interactions: [
      ...(base['interactions'] as unknown[]),
      {
        id: 'read-page',
        on: { object: 'ledger-page' },
        label: 'Read the ledger page',
        words: ['read'],
        purpose: 'search',
        resolution: 'no-roll',
        success: [{ category: 'discovery', secretId: 'page-entry', knownBy: 'actor' }],
        text: { success: 'The entry is short and plain.' },
        provenance: 'homebrew',
      },
      {
        id: 'dismiss-guard',
        on: { npc: 'guard' },
        label: 'Dismiss the guard for the night',
        words: ['dismiss'],
        requires: { 'state-is': ['guard-post', 'posted'] },
        purpose: 'other',
        resolution: 'no-roll',
        success: [{ category: 'set-state', id: 'guard-post', value: 'dismissed' }],
        text: { success: 'The guard shrugs, takes up his lantern and goes.' },
        provenance: 'homebrew',
      },
    ],
    objective: undefined,
    objectives: [
      {
        id: 'learn-entry',
        text: 'Find out who was paid.',
        completeWhen: { 'knows-secret': 'page-entry' },
      },
    ],
    ...overrides,
  });
}

/**
 * Fixture content with the custody adventure in the module layout (and the interaction
 * adventure's tools), with a handout of the page revealed by its lore.
 */
export function custodyRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = interactionRawContent();
  return {
    ...raw,
    adventures: [
      ...moduleFiles(custodyAdventureData(overrides)),
      {
        path: 'adventures/test/handouts/ledger-page.md',
        data: handoutSource(
          { id: 'ledger-page', title: 'A ledger page', revealedBy: 'page-entry' },
          'CANARY-HANDOUT-PAGE: one payment, to the goblin.',
        ),
      },
    ],
  };
}

/**
 * NPC knowledge on the fixture cave (ADR 0024, R4), neutral and generic: two NPCs who saw the same
 * event differently. The guard knows the truth about the flood and, guarded, the vault door; he
 * sincerely believes a wrong thing about the bell and honestly does not know who rang it. The
 * keeper, in the same hall, knows who rang the bell, lies about the flood on purpose and never
 * heard of the vault. Every server-only text carries a canary so secrecy tests can find leaks.
 *
 *   0123456789A
 * 0 ###########
 * 1 #12K.#CCCC#   1, 2: hero-1 and hero-2; K: the keeper (3,1)
 * 2 #.L..BCCCC#   L: a lantern anyone can pick up (2,2)
 * 3 #...G#CCCC#   G: the guard (4,3), who starts with the key to the chest
 */
export function knowledgeAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = adventureData();
  const placements = (base['placements'] as Record<string, unknown>[]).filter(
    (placement) => placement['entityId'] !== 'guard',
  );
  const objects = (base['objects'] as Record<string, unknown>[]).map((object) =>
    object['id'] === 'chest' ? { ...object, keyHolders: ['guard'] } : object,
  );
  return adventureData({
    schemaVersion: 2,
    objects: [
      ...objects,
      {
        id: 'lantern',
        name: 'Lantern',
        description: 'A dented tin lantern.',
        locationId: 'cave',
        place: { kind: 'feature', cell: [2, 2] },
        state: 'closed',
        portable: true,
      },
    ],
    placements: [
      ...placements,
      {
        entityId: 'guard',
        templateId: 'gate-guard',
        locationId: 'cave',
        cell: [4, 3],
        faction: 'neutral',
        npc: {
          attitude: 'indifferent',
          description: 'A bored guard.',
          carrying: [{ item: { kind: 'key', objectId: 'chest' }, looks: 'a brass key on a chain' }],
          gmNotes: 'CANARY-GUARD-NOTES: owes the goblin money.',
          knows: [
            { topic: 'flood', text: 'The river came over the wall at night and took the mill.' },
            {
              topic: 'vault door',
              text: 'CANARY-GUARD-VAULT: there is a door under the den floor.',
              secretId: 'vault-door',
            },
          ],
          believes: [
            { topic: 'bell', text: 'CANARY-GUARD-BELIEF: the bell rang by itself, a bad omen.' },
          ],
          doesNotKnow: ['bell ringer'],
          goals: ['CANARY-GUARD-GOAL: keep his post', 'pay the goblin back'],
          limits: 'CANARY-GUARD-LIMITS: will not speak of the vault unless friendly.',
          movedBy: 'CANARY-GUARD-MOVED: honest talk about his debt.',
          voice: ['CANARY-GUARD-VOICE: "Move along, now."'],
        },
      },
      {
        entityId: 'keeper',
        templateId: 'keeper',
        locationId: 'cave',
        cell: [3, 1],
        faction: 'neutral',
        npc: {
          attitude: 'friendly',
          description: 'An old keeper with a lantern.',
          gmNotes: 'CANARY-KEEPER-NOTES: blames the guard for the flood.',
          knows: [
            { topic: 'bell ringer', text: 'It was the miller who rang the bell, to warn us.' },
          ],
          believes: [
            {
              topic: 'flood',
              text: 'CANARY-KEEPER-LIE: the guard opened the sluice and drowned the mill.',
              sincere: false,
            },
          ],
          doesNotKnow: ['vault door'],
          voice: ['"Mind the step, young one."'],
        },
      },
    ],
    ...overrides,
  });
}

export function knowledgeRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = rawContent();
  return {
    ...raw,
    creatures: [
      ...raw.creatures,
      {
        path: 'creatures/gate-guard.json',
        data: creatureData('gate-guard', { name: 'Guard', kind: 'npc' }),
      },
      {
        path: 'creatures/keeper.json',
        data: creatureData('keeper', { name: 'Keeper', kind: 'npc' }),
      },
    ],
    adventures: [
      { path: 'adventures/test/adventure.json', data: knowledgeAdventureData(overrides) },
    ],
  };
}

/**
 * Four connected rooms in a row (ADR 0024, R4b): room-scoped context, conditional room lines,
 * server-only room notes and finds, the primer, and the playtest findings (a key that changes
 * hands, a lock its key settles, a hostile NPC's guarded topic). Neutral and generic.
 *
 *   0123456789ABC D
 * 0 ##############
 * 1 #AAABBBCCCDDD#   porter (2,1) in the hall; scribe (8,1) in the gallery; hermit (11,2) in the cell
 * 2 #1AA|BB:CC|DD#   1: hero-1 (1,2); | oak door (open) and cell door (locked); : open arch
 * 3 #AAABBBCCCDDD#   bench (1,3), ledger (5,3) in the study, easel (8,3), cot (12,3)
 * 4 ##############
 */
export function roomsAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const doorway = (a: [number, number], b: [number, number]) => ({
    between: [a, b],
    kind: 'doorway',
  });
  return adventureData({
    schemaVersion: 2,
    id: 'test-rooms',
    title: 'Test Rooms',
    startLocationId: 'house',
    locations: [
      {
        id: 'house',
        name: 'House',
        map: {
          layout: [
            '##############',
            '#AAABBBCCCDDD#',
            '#AAABBBCCCDDD#',
            '#AAABBBCCCDDD#',
            '##############',
          ],
          regions: {
            A: { id: 'hall', name: 'Hall' },
            B: { id: 'study', name: 'Study' },
            C: { id: 'gallery', name: 'Gallery' },
            D: { id: 'cell', name: 'Cell' },
          },
          edges: [doorway([3, 2], [4, 2]), doorway([6, 2], [7, 2]), doorway([9, 2], [10, 2])],
        },
      },
    ],
    placements: [
      {
        entityId: 'hero-1',
        templateId: 'hero',
        locationId: 'house',
        cell: [1, 2],
        faction: 'party',
      },
      {
        entityId: 'porter',
        templateId: 'porter',
        locationId: 'house',
        cell: [2, 1],
        faction: 'neutral',
        npc: {
          attitude: 'friendly',
          description: 'A stooped porter in a grey coat, CANARY-PORTER-LOOKS.',
          carrying: [
            {
              item: { kind: 'key', objectId: 'cell-door' },
              looks: 'a ring of iron keys on a cord',
            },
          ],
          gmNotes: 'CANARY-PORTER-NOTES: tired of the job.',
          knows: [{ topic: 'house', text: 'The house has four rooms in a row.' }],
          voice: ['"Mind the step."'],
        },
      },
      {
        entityId: 'scribe',
        templateId: 'scribe',
        locationId: 'house',
        cell: [8, 1],
        faction: 'neutral',
        npc: {
          attitude: 'hostile',
          description: 'A thin scribe with ink-stained cuffs.',
          gmNotes: 'CANARY-SCRIBE-NOTES: forged the ledger.',
          knows: [
            { topic: 'weather', text: 'Rain all week, and no end to it.' },
            {
              topic: 'ledger',
              text: 'CANARY-SCRIBE-LEDGER: I changed the figures myself.',
              secretId: 'ledger-forgery',
            },
          ],
          goals: ['keep the forgery hidden'],
          limits: 'Never admits the forgery unless cornered or trusted.',
        },
      },
      {
        entityId: 'hermit',
        templateId: 'hermit',
        locationId: 'house',
        cell: [11, 2],
        faction: 'neutral',
        npc: {
          attitude: 'indifferent',
          description: 'A hermit wrapped in blankets, CANARY-HERMIT-LOOKS.',
          gmNotes: 'CANARY-HERMIT-NOTES: has not spoken in years.',
        },
      },
    ],
    objective: {
      text: 'Reach the cell.',
      completeWhen: { objectId: 'cell-door', states: ['open'] },
    },
    objects: [
      {
        id: 'oak-door',
        name: 'Oak door',
        description: 'A heavy oak door.',
        locationId: 'house',
        place: {
          kind: 'door',
          between: [
            [3, 2],
            [4, 2],
          ],
        },
        state: 'open',
      },
      {
        id: 'cell-door',
        name: 'Cell door',
        description: 'A barred iron door.',
        locationId: 'house',
        place: {
          kind: 'door',
          between: [
            [9, 2],
            [10, 2],
          ],
        },
        state: 'locked',
        keyHolders: ['porter'],
      },
      {
        id: 'bench',
        name: 'Bench',
        description: 'A plain wooden bench, CANARY-BENCH.',
        locationId: 'house',
        place: { kind: 'feature', cell: [1, 3] },
        state: 'closed',
        fixed: true,
      },
      {
        id: 'ledger',
        name: 'Ledger',
        description: 'A thick account book, CANARY-LEDGER-LOOKS.',
        locationId: 'house',
        place: { kind: 'feature', cell: [5, 3] },
        state: 'closed',
        portable: true,
      },
      {
        id: 'easel',
        name: 'Easel',
        description: 'A painter’s easel, CANARY-EASEL.',
        locationId: 'house',
        place: { kind: 'feature', cell: [8, 3] },
        state: 'closed',
        fixed: true,
      },
      {
        id: 'cot',
        name: 'Cot',
        description: 'A narrow cot, CANARY-COT.',
        locationId: 'house',
        place: { kind: 'feature', cell: [12, 3] },
        state: 'closed',
        fixed: true,
      },
    ],
    secrets: [
      {
        id: 'ledger-forgery',
        name: 'Ledger forgery',
        kind: 'lore',
        locationId: 'house',
        discoverableFrom: ['study'],
        clue: 'The ledger figures were changed by hand.',
        gmNotes: 'DC 13 Investigation on the ledger.',
      },
    ],
    rooms: [
      {
        locationId: 'house',
        regionId: 'hall',
        description: 'A bare hall with a flagstone floor.',
        lines: [
          {
            when: { 'object-state': ['oak-door', 'open'] },
            text: 'Lamplight spills in from the study.',
          },
          {
            when: { 'object-state': ['oak-door', 'closed'] },
            text: 'The oak door is shut; the hall is dim.',
          },
          {
            when: { 'object-state': ['cell-door', 'open'] },
            text: 'A cold draught blows in from the cell.',
          },
        ],
      },
      {
        locationId: 'house',
        regionId: 'study',
        description: 'A cramped study lined with shelves.',
        gmNotes: 'CANARY-STUDY-GMNOTES: the shelves hold nothing of value.',
        searchFinds: 'CANARY-STUDY-FINDS: dust, quills, a dried inkpot.',
      },
      {
        locationId: 'house',
        regionId: 'cell',
        description: 'A cold stone cell.',
        lines: [
          {
            when: { 'object-state': ['cell-door', 'open'] },
            text: 'Air moves through the open cell door.',
          },
        ],
      },
    ],
    primer: {
      premise: 'The party visits a quiet house to see its hermit.',
      tone: 'Hushed and domestic, with a thread of unease.',
      rules: ['Nobody here fights; trouble leads to complications.'],
      offMap: 'Beyond the house is only rain and an empty lane.',
    },
    gmBriefing: 'CANARY-BRIEFING: the scribe forged the ledger.',
    ...overrides,
  });
}

export function roomsRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = rawContent();
  const npc = (id: string, name: string) => ({
    path: `creatures/${id}.json`,
    data: creatureData(id, { name, kind: 'npc' }),
  });
  return {
    ...raw,
    creatures: [
      ...raw.creatures,
      npc('porter', 'Porter'),
      npc('scribe', 'Scribe'),
      npc('hermit', 'Hermit'),
    ],
    adventures: [{ path: 'adventures/rooms/adventure.json', data: roomsAdventureData(overrides) }],
  };
}

/**
 * A disguised creature in the fixture cave (ADR 0024, R5), neutral and generic: what looks like a
 * weathered statue in the den is a hostile stone sentinel, unmasked by a lore secret anyone can
 * find there. Every true detail carries a canary, and so does the template's name, so a test can
 * prove none of it reaches a client while the disguise holds.
 *
 *   0123456789A
 * 0 ###########
 * 1 #12..#CCCF#   1, 2: hero-1 and hero-2; F: the figure (9,1)
 * 2 #....BCCgC#   g: the goblin (8,2), as in `adventureData`
 * 3 #...G#CCCC#   G: the guard (4,3)
 */
export function disguiseAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = adventureData();
  return adventureData({
    schemaVersion: 2,
    placements: [
      ...(base['placements'] as unknown[]),
      {
        entityId: 'figure',
        templateId: 'stone-watcher',
        locationId: 'cave',
        cell: [9, 1],
        faction: 'hostile',
        npc: {
          attitude: 'hostile',
          description: 'CANARY-WATCHER-LOOKS: grey stone that breathes, eyes like wet flint.',
          gmNotes: 'CANARY-WATCHER-NOTES: strikes anyone who touches the den chest.',
        },
        disguise: {
          name: 'Weathered statue',
          description: 'A weathered statue of a kneeling knight, moss in its joints.',
          revealedBy: 'figure-alive',
        },
      },
    ],
    secrets: [
      ...(base['secrets'] as unknown[]),
      {
        id: 'figure-alive',
        name: 'The statue breathes',
        kind: 'lore',
        locationId: 'cave',
        discoverableFrom: ['den'],
        clue: 'The statue is no statue: its chest rises and falls.',
        gmNotes: 'CANARY-WATCHER-SECRET: Perception DC 14 to notice the breathing.',
      },
    ],
    rooms: [
      { locationId: 'cave', regionId: 'den', description: 'A low den that smells of smoke.' },
    ],
    ...overrides,
  });
}

export function disguiseRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = rawContent();
  return {
    ...raw,
    creatures: [
      ...raw.creatures,
      {
        path: 'creatures/stone-watcher.json',
        data: creatureData('stone-watcher', {
          name: 'Stone Watcher',
          kind: 'monster',
          description: 'CANARY-WATCHER-TEMPLATE: a sentinel carved and woken.',
        }),
      },
    ],
    adventures: [
      { path: 'adventures/test/adventure.json', data: disguiseAdventureData(overrides) },
    ],
  };
}

/**
 * Escort on the fixture cave (ADR 0024 §2, R6), neutral and generic. The guard in the hall has no
 * escort settings: he goes along only while friendly. In the den, a captive is friendly but tied
 * up until someone cuts the bonds (an authored interaction), and a scout goes along only once
 * hired (an authored interaction that also starts the escort, with the acting character as
 * leader: the simplified solo companion). Bringing the captive back to the hall completes the
 * objective and reaches the ending. The gate between the one-cell arch and the den is open.
 *
 *   0123456789A
 * 0 ###########
 * 1 #12..#CCCS#   1, 2: hero-1 and hero-2; S: the scout (9,1)
 * 2 #....BCCCC#   B: the arch, one cell; the gate is on its den side
 * 3 #...G#CCPC#   G: the guard (4,3); P: the captive (8,3)
 */
export function escortAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = adventureData();
  const keep = new Set(['hero-1', 'hero-2', 'guard']);
  return adventureData({
    schemaVersion: 2,
    objective: undefined,
    placements: [
      ...(base['placements'] as Record<string, unknown>[]).filter((placement) =>
        keep.has(placement['entityId'] as string),
      ),
      {
        entityId: 'captive',
        templateId: 'traveller',
        locationId: 'cave',
        cell: [8, 3],
        faction: 'neutral',
        npc: {
          attitude: 'friendly',
          description: 'A traveller with rope around their wrists.',
          gmNotes: 'Grateful to anyone who frees them.',
        },
        escort: { restrainedWhen: { 'state-is': ['captive-bonds', 'tied'] } },
      },
      {
        entityId: 'scout',
        templateId: 'scout',
        locationId: 'cave',
        cell: [9, 1],
        faction: 'neutral',
        npc: {
          attitude: 'indifferent',
          description: 'A scout in a patched cloak, waiting for work.',
          gmNotes: 'Will guide the party for pay.',
        },
        escort: { willingWhen: { 'state-is': ['scout-hired', 'yes'] } },
      },
    ],
    objects: (base['objects'] as Record<string, unknown>[]).filter(
      (object) => object['id'] === 'gate',
    ),
    state: [
      {
        id: 'captive-bonds',
        label: 'Captive',
        values: ['tied', 'free'],
        initial: 'tied',
        visibility: 'party',
        setBy: 'authored',
      },
      {
        id: 'scout-hired',
        label: 'Scout hired',
        values: ['no', 'yes'],
        initial: 'no',
        visibility: 'gm',
        setBy: 'authored',
      },
    ],
    interactions: [
      {
        id: 'cut-bonds',
        on: { npc: 'captive' },
        label: 'Cut the captive free',
        words: ['cut', 'untie'],
        requires: { 'state-is': ['captive-bonds', 'tied'] },
        purpose: 'operate',
        resolution: 'no-roll',
        success: [{ category: 'set-state', id: 'captive-bonds', value: 'free' }],
        text: { success: 'The rope parts and the captive rubs their wrists.' },
        provenance: 'homebrew',
      },
      {
        id: 'hire-scout',
        on: { npc: 'scout' },
        label: 'Hire the scout',
        words: ['hire'],
        requires: { 'state-is': ['scout-hired', 'no'] },
        purpose: 'other',
        resolution: 'no-roll',
        success: [
          { category: 'set-state', id: 'scout-hired', value: 'yes' },
          { category: 'escort', npcId: 'scout', leaderId: 'actor' },
        ],
        text: { success: 'The scout shoulders a pack and falls in beside you.' },
        provenance: 'homebrew',
      },
    ],
    objectives: [
      {
        id: 'rescue',
        text: 'Bring the captive back to the hall.',
        completeWhen: {
          'present-in-region': { who: 'captive', locationId: 'cave', regionId: 'hall' },
        },
      },
    ],
    endings: [{ id: 'home', when: { 'objective-done': 'rescue' }, text: 'The captive is safe.' }],
    ...overrides,
  });
}

export function escortRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = rawContent();
  return {
    ...raw,
    creatures: [
      ...raw.creatures,
      { path: 'creatures/traveller.json', data: creatureData('traveller', { name: 'Traveller' }) },
      { path: 'creatures/scout.json', data: creatureData('scout', { name: 'Scout' }) },
    ],
    adventures: [{ path: 'adventures/test/adventure.json', data: escortAdventureData(overrides) }],
  };
}

/**
 * The escort cave with a one-square passage and two things worked by mechanisms that share words
 * (Engine PR A, after the R8 readiness review). Neutral and generic.
 *
 *   0123456789012
 * 0 #############
 * 1 #AAAA###CCCC#   hero-1 (1,1), hero-2 (2,1); the ring that works the gate at (4,1)
 * 2 #AAAABNNCCCC#   the gate between arch (5,2) and passage (6,2) (bar or ring)
 * 3 #AAAA###CCCC#   floor grate at (3,3) (bar or lever); guard (4,3); captive (8,3), scout (9,1)
 * 4 #############
 */
export function narrowAdventureData(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = escortAdventureData();
  const worked = (
    id: string,
    name: string,
    place: Record<string, unknown>,
    mechanism: Record<string, unknown>,
  ) => ({
    id,
    name,
    description: `A ${name.toLowerCase()} worked by a mechanism.`,
    locationId: 'cave',
    place,
    state: 'closed',
    mechanism,
  });
  return escortAdventureData({
    locations: [
      {
        id: 'cave',
        name: 'Cave',
        map: {
          layout: [
            '#############',
            '#AAAA###CCCC#',
            '#AAAABNNCCCC#',
            '#AAAA###CCCC#',
            '#############',
          ],
          regions: {
            A: { id: 'hall', name: 'Hall' },
            B: { id: 'arch', name: 'Arch' },
            N: { id: 'passage', name: 'Passage' },
            C: { id: 'den', name: 'Den' },
          },
          edges: [
            {
              between: [
                [4, 2],
                [5, 2],
              ],
              kind: 'doorway',
            },
            {
              between: [
                [5, 2],
                [6, 2],
              ],
              kind: 'doorway',
            },
            {
              between: [
                [7, 2],
                [8, 2],
              ],
              kind: 'doorway',
            },
          ],
        },
      },
    ],
    objects: [
      worked(
        'grate',
        'Grate',
        { kind: 'feature', cell: [3, 3] },
        {
          name: 'iron bar',
          verbs: ['pull', 'press'],
          words: ['bar', 'lever'],
          opensTo: 'open',
          text: 'The bar drops and the grate swings up.',
        },
      ),
      worked(
        'gate',
        'Gate',
        {
          kind: 'door',
          between: [
            [5, 2],
            [6, 2],
          ],
        },
        {
          name: 'brass ring',
          verbs: ['pull', 'press'],
          words: ['bar', 'ring'],
          opensTo: 'open',
          text: 'The ring turns and the gate rolls aside.',
          at: [4, 1],
        },
      ),
    ],
    secrets: (base['secrets'] as Record<string, unknown>[]).filter(
      (secret) => secret['kind'] !== 'secret-door',
    ),
    // No vault here: the guard knows of none.
    placements: (base['placements'] as Record<string, unknown>[]).map((placement) => {
      if (placement['entityId'] !== 'guard') return placement;
      const { knows: _knows, ...npc } = placement['npc'] as Record<string, unknown>;
      return { ...placement, npc };
    }),
    ...overrides,
  });
}

export function narrowRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = escortRawContent();
  return {
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: narrowAdventureData(overrides) }],
  };
}

/**
 * The SRD backgrounds and Origin feats in `content/` (C3a), as raw files, with the spells the
 * tests choose for Magic Initiate (C3g).
 */
export function originFiles(): {
  backgrounds: RawContentFile[];
  feats: RawContentFile[];
  species: RawContentFile[];
  spells: RawContentFile[];
} {
  return {
    spells: spellFiles(),
    species: [dragonborn, dwarf, elf, gnome, goliath, halfling, human, orc, tiefling].map(
      (data) => ({ path: `species/${data.id}.json`, data }),
    ),
    backgrounds: [acolyte, criminal, sage, soldier].map((data) => ({
      path: `backgrounds/${data.id}.json`,
      data,
    })),
    feats: [alert, magicInitiate, savageAttacker, skilled].map((data) => ({
      path: `feats/${data.id}.json`,
      data,
    })),
  };
}

/**
 * The SRD Fighter and Rogue with the Champion and Thief subclasses, the General and Fighting
 * Style feats they can take (C3d), and the Cleric and Wizard with the Life Domain and Evoker
 * (C3e) and the spells the tests choose (C3g), as raw files. Kept apart from `originFiles` so that origin
 * tests keep a class without features (core traits only). Includes a test-only Barbarian path.
 */
export function classFiles(): {
  classes: RawContentFile[];
  subclasses: RawContentFile[];
  feats: RawContentFile[];
  spells: RawContentFile[];
} {
  return {
    spells: spellFiles(),
    classes: [
      fighter,
      rogue,
      cleric,
      wizard,
      barbarian,
      warlock,
      ranger,
      bard,
      paladin,
      sorcerer,
    ].map((data) => ({
      path: `classes/${data.id}.json`,
      data,
    })),
    subclasses: [
      champion,
      thief,
      lifeDomain,
      evoker,
      berserker,
      fiend,
      hunter,
      lore,
      devotion,
      draconic,
    ].map((data) => ({
      path: `subclasses/${data.id}.json`,
      data,
    })),
    feats: [
      abilityScoreImprovement,
      grappler,
      archery,
      defense,
      greatWeaponFighting,
      twoWeaponFighting,
    ].map((data) => ({ path: `feats/${data.id}.json`, data })),
  };
}

/** Test-only Ranger with the Hunter subclass. SRD 5.2.1 pp. 57–61. */
export function rangerData(
  level = 5,
  choices: Record<string, unknown> = {},
): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 10,
      dexterity: 14,
      constitution: 13,
      intelligence: 12,
      wisdom: 15,
      charisma: 8,
    },
    character: {
      classes: [{ class: 'ranger', level }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { dexterity: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'ranger.skills': ['insight', 'survival', 'stealth'],
        'ranger.weapon-mastery': ['longsword', 'dagger'],
        'ranger.prepared': [
          'cure-wounds',
          'detect-magic',
          'goodberry',
          'alarm',
          'entangle',
          'aid',
        ].slice(0, level + 1),
        ...(level >= 2
          ? {
              'ranger.expertise': ['survival'],
              'ranger.languages': ['elvish', 'halfling'],
              'ranger.fighting-style': 'archery',
            }
          : {}),
        ...(level >= 3 ? { 'ranger.subclass': 'hunter' } : {}),
        ...(level >= 4
          ? {
              'ranger.feat-4': 'ability-score-improvement',
              'ranger.feat-4.increase': { wisdom: 2 },
            }
          : {}),
        ...choices,
      },
    },
  });
}

/** Neutral Bard and College of Lore. SRD 5.2.1 pp. 31–35. */
export function bardData(
  level = 5,
  choices: Record<string, unknown> = {},
): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 8,
      dexterity: 14,
      constitution: 13,
      intelligence: 12,
      wisdom: 10,
      charisma: 15,
    },
    character: {
      classes: [{ class: 'bard', level }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { dexterity: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'bard.skills': ['history', 'arcana', 'performance'],
        'bard.instruments': ['flute', 'drum', 'viol'],
        ...(level >= 2 ? { 'bard.expertise': ['history', 'performance'] } : {}),
        'bard.cantrips': ['light', 'mage-hand', 'prestidigitation'].slice(0, level >= 4 ? 3 : 2),
        'bard.prepared': [
          'detect-magic',
          'charm-person',
          'bane',
          'cure-wounds',
          'healing-word',
          'invisibility',
          'hold-person',
          'dispel-magic',
          'mass-healing-word',
        ].slice(0, level === 5 ? 9 : level + 3),
        ...(level >= 3
          ? {
              'bard.subclass': 'college-of-lore',
              'bard.subclass.skills': ['insight', 'persuasion', 'deception'],
            }
          : {}),
        ...(level >= 4
          ? {
              'bard.feat-4': 'ability-score-improvement',
              'bard.feat-4.increase': { charisma: 2 },
            }
          : {}),
        ...choices,
      },
    },
  });
}

/** Test-only Paladin with the Oath of Devotion. SRD 5.2.1 pp. 53–56. */
export function paladinData(
  level = 5,
  choices: Record<string, unknown> = {},
): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 14,
      dexterity: 12,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 15,
    },
    character: {
      classes: [{ class: 'paladin', level }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { strength: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'paladin.skills': ['insight', 'religion'],
        'paladin.weapon-mastery': ['longsword', 'dagger'],
        'paladin.prepared': [
          'cure-wounds',
          'detect-magic',
          'bless',
          'command',
          'detect-evil-and-good',
          'lesser-restoration',
        ].slice(0, level + 1),
        ...(level >= 2 ? { 'paladin.fighting-style': 'defense' } : {}),
        ...(level >= 3 ? { 'paladin.subclass': 'oath-of-devotion' } : {}),
        ...(level >= 4
          ? {
              'paladin.feat-4': 'ability-score-improvement',
              'paladin.feat-4.increase': { charisma: 2 },
            }
          : {}),
        ...choices,
      },
    },
  });
}

/** Neutral Sorcerer and Draconic Sorcery. SRD 5.2.1 pp. 64–70. */
export function sorcererData(
  level = 5,
  choices: Record<string, unknown> = {},
  equipment: Record<string, unknown>[] = [],
): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 8,
      dexterity: 14,
      constitution: 13,
      intelligence: 12,
      wisdom: 10,
      charisma: 15,
    },
    character: {
      classes: [{ class: 'sorcerer', level }],
      equipment,
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { dexterity: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'sorcerer.skills': ['deception', 'arcana'],
        'sorcerer.cantrips': [
          'fire-bolt',
          'chill-touch',
          'mage-hand',
          'ray-of-frost',
          'prestidigitation',
        ].slice(0, level >= 4 ? 5 : 4),
        'sorcerer.prepared': [
          'detect-magic',
          'burning-hands',
          'thunderwave',
          'shield',
          'invisibility',
          'web',
          'suggestion',
          'fireball',
          'dispel-magic',
        ].slice(0, [2, 4, 6, 7, 9][level - 1]),
        ...(level >= 2 ? { 'sorcerer.metamagic': ['quickened', 'careful'] } : {}),
        ...(level >= 3 ? { 'sorcerer.subclass': 'draconic-sorcery' } : {}),
        ...(level >= 4
          ? {
              'sorcerer.feat-4': 'ability-score-improvement',
              'sorcerer.feat-4.increase': { charisma: 2 },
            }
          : {}),
        ...choices,
      },
    },
  });
}

/** Test-only Soldier Human for Pact Magic, SRD 5.2.1 pp. 70–76. */
export function warlockData(
  level = 5,
  choices: Record<string, unknown> = {},
): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 8,
      dexterity: 14,
      constitution: 13,
      intelligence: 12,
      wisdom: 10,
      charisma: 15,
    },
    character: {
      classes: [{ class: 'warlock', level }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { dexterity: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'warlock.skills': ['history', 'arcana'],
        'warlock.cantrips': ['chill-touch', 'mage-hand', 'prestidigitation'].slice(
          0,
          level >= 4 ? 3 : 2,
        ),
        'warlock.prepared': [
          'detect-magic',
          'charm-person',
          'bane',
          'mirror-image',
          'invisibility',
          'fly',
        ].slice(0, level + 1),
        ...(level >= 3 ? { 'warlock.subclass': 'fiend' } : {}),
        ...(level >= 4
          ? {
              'warlock.feat-4': 'ability-score-improvement',
              'warlock.feat-4.increase': { charisma: 2 },
            }
          : {}),
        ...choices,
      },
    },
  });
}

/** A test-only Soldier Human. SRD 5.2.1 pp. 28–30. No campaign character or narrative. */
export function barbarianData(
  level = 5,
  equipment: Record<string, unknown>[] = [],
  choices: Record<string, unknown> = {},
): Record<string, unknown> {
  return creatureData('hero', {
    abilities: {
      strength: 15,
      dexterity: 14,
      constitution: 13,
      intelligence: 8,
      wisdom: 10,
      charisma: 12,
    },
    character: {
      classes: [{ class: 'barbarian', level }],
      background: 'soldier',
      species: 'human',
      abilityMethod: 'standard-array',
      equipment,
      choices: {
        'background.ability-scores': { strength: 2, constitution: 1 },
        'background.tool': 'dice-set',
        'origin.languages': ['dwarvish', 'giant'],
        'species.skillful': ['perception'],
        'species.versatile': 'alert',
        'barbarian.skills': ['animal-handling', 'survival'],
        'barbarian.weapon-mastery': ['greatsword', 'handaxe'],
        ...(level >= 3
          ? {
              'barbarian.primal-knowledge': ['nature'],
              'barbarian.subclass': 'berserker',
            }
          : {}),
        ...(level >= 4
          ? {
              'barbarian.feat-4': 'ability-score-improvement',
              'barbarian.feat-4.increase': { constitution: 2 },
              'barbarian.weapon-mastery-4': ['longsword'],
            }
          : {}),
        ...choices,
      },
    },
  });
}

/**
 * A level-5 Rogue with the Criminal background, built from origins (C3a): test data only, not a
 * playable character. Base scores are the SRD's Standard Array suggestion for a Rogue (p. 21);
 * the background adds +1 to Dexterity, Constitution and Intelligence.
 */
export function criminalRogueData(
  id = 'criminal-rogue',
  character: Record<string, unknown> = {},
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return creatureData(id, {
    abilities: {
      strength: 12,
      dexterity: 15,
      constitution: 13,
      intelligence: 14,
      wisdom: 10,
      charisma: 8,
    },
    character: {
      classes: [{ class: 'rogue', level: 5 }],
      background: 'criminal',
      abilityMethod: 'standard-array',
      choices: {
        'background.ability-scores': { dexterity: 1, constitution: 1, intelligence: 1 },
        'origin.languages': ['elvish', 'halfling'],
      },
      ...character,
    },
    ...overrides,
  });
}

/**
 * An adventure split into the module layout (ADR 0024 §6, R7): adventure.json, cast.json,
 * objects.json and one locations/<id>.json per location, its rooms inside it.
 */
export function moduleFiles(
  data: Record<string, unknown>,
  folder = 'adventures/test',
): RawContentFile[] {
  const {
    locations = [],
    rooms = [],
    placements,
    objects,
    secrets,
    interactions,
    ...main
  } = data as Record<string, unknown> & {
    locations?: Record<string, unknown>[];
    rooms?: Record<string, unknown>[];
  };
  const files: RawContentFile[] = [
    { path: `${folder}/adventure.json`, data: main },
    { path: `${folder}/cast.json`, data: { placements } },
    {
      path: `${folder}/objects.json`,
      data: {
        ...(objects !== undefined ? { objects } : {}),
        ...(secrets !== undefined ? { secrets } : {}),
        ...(interactions !== undefined ? { interactions } : {}),
      },
    },
  ];
  for (const location of locations) {
    const own = rooms
      .filter((room) => room['locationId'] === location['id'])
      .map(({ locationId: _omit, ...room }) => room);
    files.push({
      path: `${folder}/locations/${String(location['id'])}.json`,
      data: { ...location, ...(own.length > 0 ? { rooms: own } : {}) },
    });
  }
  return files;
}

/** A handout file's Markdown (R7). */
export function handoutSource(fields: Record<string, string>, text: string): string {
  const lines = Object.entries(fields).map(([key, value]) => `${key}: ${value}`);
  return ['---', ...lines, '---', '', text, ''].join('\n');
}

/**
 * The test dungeon at schema version 2 in the module layout, with two handouts: a map revealed
 * by the vault door (a party discovery) and a note revealed by the guard's debt (lore a single
 * character can learn privately). Neutral; every handout text carries a canary.
 */
export function handoutRawContent(overrides: Record<string, unknown> = {}): RawContent {
  const raw = rawContent();
  return {
    ...raw,
    adventures: [
      ...moduleFiles(adventureData({ schemaVersion: 2, ...overrides })),
      {
        path: 'adventures/test/handouts/vault-map.md',
        data: handoutSource(
          { id: 'vault-map', title: 'A map of the vault', revealedBy: 'vault-door' },
          'A rough sketch of the den.\n\nCANARY-HANDOUT-MAP: the vault lies under the den floor.',
        ),
      },
      {
        path: 'adventures/test/handouts/debt-note.md',
        data: handoutSource(
          { id: 'debt-note', title: 'An IOU', revealedBy: 'guard-debt' },
          'CANARY-HANDOUT-NOTE: the guard owes three silver.',
        ),
      },
    ],
  };
}

/**
 * The handout dungeon where the guard can tell what he knows (task #87). Neutral content.
 * - `debt` reveals the lore secret `guard-debt` (handout: the IOU). It has no text of its own, so
 *   the guard says the clue itself: an answer that already says all of it.
 * - `shed` reveals `shed-key`, no handout. His answer ("Try the shed.") says less than the clue.
 * - `old debt` reveals `old-debt`, which has the same name as `guard-debt`, its own clue and no
 *   handout.
 * - `ledger` (no topic) has a handout whose text already says its clue.
 */
export function handoutTellRawContent(): RawContent {
  const base = adventureData();
  const placements = (base['placements'] as Record<string, unknown>[]).map((placement) => {
    if (placement['entityId'] !== 'guard') return placement;
    const npc = placement['npc'] as Record<string, unknown>;
    return {
      ...placement,
      npc: {
        ...npc,
        knows: [
          { topic: 'debt', secretId: 'guard-debt' },
          { topic: 'shed', text: 'Try the shed.', secretId: 'shed-key' },
          { topic: 'old debt', text: 'Last winter I owed him more.', secretId: 'old-debt' },
        ],
      },
    };
  });
  const lore = (id: string, name: string, clue: string) => ({
    id,
    name,
    kind: 'lore',
    locationId: 'cave',
    discoverableFrom: ['hall'],
    clue,
    gmNotes: 'Insight DC 10.',
  });
  const secrets = [
    ...(base['secrets'] as Record<string, unknown>[]),
    lore('old-debt', 'Guard debt', 'The guard owed the goblin before, too.'),
    lore('shed-key', 'Where the key is', 'The key is in the shed, under the loose board.'),
    lore('ledger', 'The ledger', 'The ledger names the buyer.'),
  ];
  const raw = handoutRawContent({ placements, secrets });
  return {
    ...raw,
    adventures: [
      ...raw.adventures,
      {
        path: 'adventures/test/handouts/ledger-page.md',
        data: handoutSource(
          { id: 'ledger-page', title: 'A ledger page', revealedBy: 'ledger' },
          'CANARY-HANDOUT-LEDGER. The ledger names the buyer: a tall stranger.',
        ),
      },
    ],
  };
}

/**
 * The knowledge cave with the guard's topics given disclosure fields (task #74). Neutral content;
 * the `about` phrases are server-only.
 * - `flood`: no fields, so it keeps the R4 behaviour (compatibility);
 * - `patrols`: free while he is at least indifferent (he is), with an `about` for paraphrase;
 * - `vault door` (reveals a secret): free once friendly, `guarded` so a check gets it sooner;
 * - `bell` (a belief): told only once friendly, with no check route.
 */
export function disclosureAdventureData(): Record<string, unknown> {
  const base = knowledgeAdventureData();
  const friendly = { 'attitude-at-least': ['guard', 'friendly'] };
  const placements = (base['placements'] as Record<string, unknown>[]).map((placement) => {
    if (placement['entityId'] !== 'guard') return placement;
    const npc = placement['npc'] as Record<string, unknown>;
    return {
      ...placement,
      npc: {
        ...npc,
        knows: [
          { topic: 'flood', text: 'The river came over the wall at night and took the mill.' },
          {
            topic: 'patrols',
            text: 'The watch walks the wall at dusk and again at dawn.',
            about: 'watch rounds on the wall',
            shareWhen: { 'attitude-at-least': ['guard', 'indifferent'] },
          },
          {
            topic: 'vault door',
            text: 'CANARY-GUARD-VAULT: there is a door under the den floor.',
            secretId: 'vault-door',
            about: 'another way down below the den',
            shareWhen: friendly,
            guarded: true,
          },
        ],
        believes: [
          {
            topic: 'bell',
            text: 'CANARY-GUARD-BELIEF: the bell rang by itself, a bad omen.',
            shareWhen: friendly,
          },
        ],
      },
    };
  });
  return { ...base, placements };
}

export function disclosureRawContent(): RawContent {
  const raw = knowledgeRawContent();
  return {
    ...raw,
    adventures: [{ path: 'adventures/test/adventure.json', data: disclosureAdventureData() }],
  };
}

/** Options for the neutral doors fixture (task #86). */
export interface DoorsFixture {
  /** States of the two doors; a door left out is not there. */
  readonly doors?: { readonly a?: string; readonly b?: string };
  /** Both doors under one name, to leave only state and distance to tell them apart. */
  readonly sameNames?: boolean;
  /** Where hero-1 stands (before any rotation). */
  readonly hero?: readonly [number, number];
  /** A wall down the middle of the hall: one room, two halves with no way between them. */
  readonly split?: boolean;
  /** A hostile creature in the hall. */
  readonly hostile?: boolean;
  /** The same layout turned on its side (rows become columns). */
  readonly rotate?: boolean;
  /** Objects listed in reverse order. */
  readonly reverse?: boolean;
  /** A niche hidden in the hall wall (a hidden-object secret) and a crate in the far room. */
  readonly hidden?: boolean;
  /** A lever in the hall whose authored interaction opens the oak door across the room. */
  readonly lever?: boolean;
  /** The iron door is worked by a ring at (4,1), on the western side of a split hall. */
  readonly control?: boolean;
}

/**
 * A neutral hall with two doors in its south wall (task #86): the oak door to a side room and the
 * iron door to another, a window and a table that share words with the doors. Generic names
 * only. Rotated, every [col, row] becomes [row, col].
 *
 *   0123456789012
 * 0 #############
 * 1 #HHHHHHHHHHH#   hero-1 (10,1), hero-2 (11,3), barred window (11,1)
 * 2 #HHHHHHHHHHH#   oak table (5,2)
 * 3 #HHHHHHHHHHH#
 * 4 #HHHHHHHHHHH#
 * 5 ##W#####E####   oak door between (2,4) and (2,5); iron door between (8,4) and (8,5)
 * 6 ##W#####E####
 * 7 #############
 */
export function doorsAdventureData(options: DoorsFixture = {}): Record<string, unknown> {
  const doors = options.doors ?? { a: 'closed', b: 'closed' };
  const turn = (cell: readonly [number, number]): [number, number] =>
    options.rotate ? [cell[1], cell[0]] : [cell[0], cell[1]];
  let layout = [
    '#############',
    '#HHHHHHHHHHH#',
    '#HHHHHHHHHHH#',
    '#HHHHHHHHHHH#',
    '#HHHHHHHHHHH#',
    '##W#####E####',
    '##W#####E####',
    '#############',
  ];
  if (options.split)
    layout = layout.map((row, r) =>
      r >= 1 && r <= 4 ? `${row.slice(0, 6)}#${row.slice(7)}` : row,
    );
  if (options.rotate) {
    layout = [...layout[0]!].map((_, c) => layout.map((row) => row[c]!).join(''));
  }
  const door = (
    id: string,
    name: string,
    description: string,
    at: [number, number],
    state: string,
  ) => ({
    id,
    name,
    description,
    locationId: 'cave',
    place: { kind: 'door', between: [turn(at), turn([at[0], at[1] + 1])] },
    state,
  });
  const objects: Record<string, unknown>[] = [];
  if (doors.a) {
    objects.push(
      door(
        'door-a',
        options.sameNames ? 'Wooden door' : 'Oak door',
        'A plain door of dark oak planks.',
        [2, 4],
        doors.a,
      ),
    );
  }
  if (doors.b) {
    objects.push(
      door(
        'door-b',
        options.sameNames ? 'Wooden door' : 'Iron door',
        'A heavy door bound with iron.',
        [8, 4],
        doors.b,
      ),
    );
  }
  objects.push(
    {
      id: 'window',
      name: 'Barred window',
      description: 'A narrow window behind iron bars.',
      locationId: 'cave',
      place: { kind: 'feature', cell: turn([11, 1]) },
      state: 'closed',
    },
    {
      id: 'table',
      name: 'Oak table',
      description: 'A long oak table with a closed drawer.',
      locationId: 'cave',
      place: { kind: 'feature', cell: turn([5, 2]) },
      state: 'closed',
    },
  );
  if (options.control) {
    const iron = objects.find((object) => object['id'] === 'door-b');
    if (iron) {
      iron['mechanism'] = {
        name: 'brass ring',
        verbs: ['pull'],
        words: ['ring'],
        opensTo: 'open',
        text: 'The ring turns and the iron door swings open.',
        at: turn([4, 1]),
      };
    }
  }
  if (options.hidden) {
    objects.push(
      {
        id: 'niche',
        name: 'Wall niche',
        description: 'A small niche behind a loose panel.',
        locationId: 'cave',
        place: { kind: 'feature', cell: turn([1, 2]) },
        state: 'closed',
        concealedBy: 'loose-panel',
      },
      {
        id: 'crate',
        name: 'Crate',
        description: 'A plain wooden crate.',
        locationId: 'cave',
        place: { kind: 'feature', cell: turn([8, 6]) },
        state: 'closed',
      },
    );
  }
  if (options.lever) {
    objects.push({
      id: 'lever',
      name: 'Lever',
      description: 'An iron lever set in the floor.',
      locationId: 'cave',
      place: { kind: 'feature', cell: turn([10, 2]) },
      state: 'closed',
      fixed: true,
    });
  }
  if (options.reverse) objects.reverse();
  const edge = (at: [number, number]) => ({
    between: [turn(at), turn([at[0], at[1] + 1])],
    kind: 'doorway',
  });
  return adventureData({
    schemaVersion: 2,
    objective: undefined,
    locations: [
      {
        id: 'cave',
        name: 'Cellars',
        map: {
          layout,
          regions: {
            H: { id: 'hall', name: 'Hall' },
            W: { id: 'side-room', name: 'Storeroom' },
            E: { id: 'far-room', name: 'Wine cellar' },
          },
          edges: [edge([2, 4]), edge([8, 4])],
        },
      },
    ],
    placements: [
      {
        entityId: 'hero-1',
        templateId: 'hero',
        locationId: 'cave',
        cell: turn(options.hero ?? [10, 1]),
        faction: 'party',
      },
      {
        entityId: 'hero-2',
        templateId: 'hero',
        locationId: 'cave',
        cell: turn(options.split ? [1, 1] : [11, 3]),
        faction: 'party',
      },
      ...(options.hostile
        ? [
            {
              entityId: 'brute',
              templateId: 'brute',
              locationId: 'cave',
              cell: turn([6, 2]),
              faction: 'hostile',
            },
          ]
        : []),
    ],
    objects,
    secrets: options.hidden
      ? [
          {
            id: 'loose-panel',
            name: 'Loose panel',
            kind: 'hidden-object',
            locationId: 'cave',
            discoverableFrom: ['hall'],
            clue: 'One wall panel is loose; a niche lies behind it.',
            gmNotes: 'Found by searching the hall.',
          },
        ]
      : [],
    interactions: options.lever
      ? [
          {
            id: 'pull-lever',
            on: { object: 'lever' },
            label: 'Pull the lever',
            words: ['pull'],
            purpose: 'operate',
            resolution: 'no-roll',
            success: [{ category: 'environment', objectId: 'door-a', state: 'open' }],
            text: { success: 'Chains rattle and the oak door swings open.' },
            provenance: 'homebrew',
          },
        ]
      : [],
    objectives: [],
    endings: [],
  });
}

export function doorsRawContent(options: DoorsFixture = {}): RawContent {
  return {
    ...rawContent(),
    adventures: [{ path: 'adventures/test/adventure.json', data: doorsAdventureData(options) }],
  };
}

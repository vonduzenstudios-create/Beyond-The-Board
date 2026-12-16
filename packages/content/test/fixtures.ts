import type { RawContent } from '../src';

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

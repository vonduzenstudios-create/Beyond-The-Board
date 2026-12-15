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

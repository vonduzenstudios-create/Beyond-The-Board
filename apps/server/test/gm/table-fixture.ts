import { loadContent } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';

/** Neutral rooms with an articulate porter, a visible foe and a second foe behind a locked door. */
export function tableFixture(twins = false) {
  const raw = roomsRawContent();
  const adventure = raw.adventures[0]!.data as Record<string, unknown>;
  const placements = adventure.placements as Record<string, unknown>[];
  const porter = placements.find((p) => p.entityId === 'porter')!.npc as Record<string, unknown>;
  porter.speechStyle = 'Dry and weary. Give a short answer, then ask a practical question.';
  porter.publicRole = 'I keep the front door. The gardener is my sister.';
  porter.voice = ['CANARY-PRIVATE-VOICE'];
  porter.goals = ['CANARY-PRIVATE-GOAL'];
  for (const file of raw.creatures) {
    const creature = file.data as Record<string, unknown>;
    if (creature.id !== 'hero' && creature.id !== 'brute') continue;
    creature.combat = {
      armorClass: 14,
      hitPoints: 12,
      initiative: creature.id === 'hero' ? 5 : 0,
      attacks: [
        {
          id: 'club',
          name: 'Club',
          type: 'melee',
          bonus: 4,
          damage: { average: twins ? 12 : 5, type: 'bludgeoning' },
        },
      ],
    };
  }
  for (const [id, col] of [
    ['brute-1', 3],
    ['unseen', 12],
  ] as const) {
    placements.push({
      entityId: id,
      templateId: 'brute',
      locationId: 'house',
      cell: [col, 3],
      faction: 'hostile',
    });
  }
  if (twins) {
    placements.push({
      entityId: 'brute-2',
      templateId: 'brute',
      locationId: 'house',
      cell: [1, 1],
      faction: 'hostile',
    });
  }
  adventure.encounters = [
    {
      id: 'house-fight',
      name: 'House fight',
      locationId: 'house',
      foes: twins ? ['brute-1', 'brute-2', 'unseen'] : ['brute-1', 'unseen'],
      provenance: 'homebrew',
    },
  ];
  const loaded = loadContent(raw);
  if (!loaded.ok) throw new Error(loaded.problems.map((p) => p.message).join('\n'));
  return loaded.bundle;
}

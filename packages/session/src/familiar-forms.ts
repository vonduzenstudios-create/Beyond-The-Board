import type { CreatureTemplate, CombatProfile } from '@btb/content';
import type { Companion } from '@btb/protocol';
import { abilityModifier } from '@btb/rules';

// SRD 5.2.1, Find Familiar and the corresponding Beast stat blocks.
// The board is planar. Winged forms fly within its open spaces.
type Form = Companion['familiar']['form'];
// SRD 5.2.1 pp. 345–364. Perception proficiency stays with the creature.
export const familiarSense: Record<Form, string> = {
  bat: 'Blindsight 60 ft',
  cat: 'Darkvision 60 ft',
  frog: 'Darkvision 30 ft',
  hawk: 'Normal vision',
  lizard: 'Darkvision 30 ft',
  octopus: 'Darkvision 30 ft',
  owl: 'Darkvision 120 ft',
  rat: 'Darkvision 30 ft',
  raven: 'Normal vision',
  spider: 'Darkvision 30 ft',
  weasel: 'Darkvision 60 ft',
};
type Stats = [
  ac: number,
  hp: number,
  speed: number,
  str: number,
  dex: number,
  con: number,
  int: number,
  wis: number,
  cha: number,
];
const forms: Record<Form, Stats> = {
  bat: [12, 1, 30, 2, 15, 8, 2, 12, 4],
  cat: [12, 2, 40, 3, 15, 10, 3, 12, 7],
  frog: [11, 1, 20, 1, 13, 8, 1, 8, 3],
  hawk: [13, 1, 60, 5, 16, 8, 2, 14, 6],
  lizard: [10, 2, 20, 2, 11, 10, 1, 8, 3],
  octopus: [12, 3, 5, 4, 15, 11, 3, 10, 4],
  owl: [11, 1, 60, 3, 13, 8, 2, 12, 7],
  rat: [10, 1, 20, 2, 11, 9, 2, 10, 4],
  raven: [12, 2, 50, 2, 14, 10, 5, 13, 6],
  spider: [12, 1, 20, 2, 14, 8, 1, 10, 2],
  weasel: [13, 1, 30, 3, 16, 8, 2, 12, 3],
};
export const familiarTemplates = new Map<string, CreatureTemplate>();
const profiles = new Map<string, CombatProfile>();
for (const form of Object.keys(forms) as Form[]) {
  const [
    armorClass,
    hitPointMaximum,
    speedFeet,
    strength,
    dexterity,
    constitution,
    intelligence,
    wisdom,
    charisma,
  ] = forms[form];
  const id = 'spirit-form-' + form;
  familiarTemplates.set(id, {
    schemaVersion: 1,
    id,
    name: form[0]!.toUpperCase() + form.slice(1) + ' familiar',
    kind: 'npc',
    provenance: 'srd-5.2.1',
    size: form === 'octopus' ? 'small' : 'tiny',
    speedFeet,
    description: 'Summoned spirit. Acts on its own initiative and cannot attack.',
    miniature: {
      form: 'spirit',
      heightMeters: 0.85,
      build: 'small',
      ears: 'round',
      outfit: 'robe',
      accessories: [],
      effects: [],
      palette: { primary: '#278b96', secondary: '#113755', skin: '#9df6f2', accent: '#ffce78' },
    },
    abilities: { strength, dexterity, constitution, intelligence, wisdom, charisma },
    skillProficiencies: [],
    toolProficiencies: [],
  });
  profiles.set(id, {
    armorClass,
    hitPointMaximum,
    speedFeet,
    dexterity,
    initiative: [
      { value: abilityModifier(dexterity), label: 'Dexterity', provenance: 'srd-5.2.1' },
    ],
    attacks: [],
  });
}
export function familiarProfile(id: string) {
  return profiles.get(id);
}

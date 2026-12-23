import { COMBAT_PROVENANCE } from '@btb/rules';

/**
 * Short rules reminders for the question at hand, not a second combat resolver.
 * SRD 5.2.1 pp. 7–17 and Rules Glossary (named actions). Implementation notes
 * describe ADR 0035 only. The session, never this text, decides legality and costs.
 */
const topics: readonly [RegExp, string, string?][] = [
  [
    /\binitiative\b/i,
    'Initiative is a Dexterity check. Higher totals act first and the order repeats each round.',
  ],
  [
    /\b(?:move|movement|dash|feet)\b/i,
    'You can split movement around your action. Dash uses an action to add your current Speed to your movement this turn.',
  ],
  [
    /\b(?:attack rolls?|armor class|armour class|criticals?|crit|damage|natural (?:1|20))\b/i,
    'An attack total meeting AC hits. A natural 1 misses. A natural 20 hits critically. Roll damage dice twice on a critical hit and add modifiers once.',
    'This build uses fixed average damage for stat blocks, even on a critical hit.',
  ],
  [
    /\b(?:disadvantage|advantage)\b/i,
    'Advantage takes the higher of two d20s and Disadvantage the lower. They cancel each other. Multiple sources of one kind do not stack.',
  ],
  [
    /\b(?:ranged?|shoot|bow|shortbow|longbow)\b/i,
    'Beyond normal range you have Disadvantage. Beyond long range you cannot hit. A non-incapacitated enemy within 5 feet who can see you also imposes Disadvantage on ranged attacks.',
    'This build checks proximity to standing enemies without testing their sight.',
  ],
  [/\bbloodied\b/i, 'Bloodied means half maximum Hit Points or less. It has no inherent penalty.'],
  [
    /\b(?:talk(?:ing)?|speak(?:ing)?|shout(?:ing)?|persua(?:de|ding|sion)|influence)\b/i,
    'Brief speech on your turn is free. Extended communication such as persuasion costs an action.',
    'This build permits dialogue without spending your combat action.',
  ],
  [
    /\b(?:opportunity|disengage|provoke)\b/i,
    'When a visible creature leaves your reach, you may spend your Reaction for a melee attack just before it leaves. Teleportation and being moved without spending movement, an action, Bonus Action or Reaction avoid this. Disengage uses an action to prevent these attacks against your movement this turn.',
    'Disengage and Opportunity Attacks are not implemented here.',
  ],
  [
    /\bdodge\b/i,
    'Dodge costs an action. Until your next turn starts, attackers you see have Disadvantage against you and you have Advantage on Dexterity saves. Incapacitation or zero Speed ends the benefit.',
    'Dodge is not implemented here.',
  ],
  [
    /\bready\b/i,
    'Ready spends your action now. Name a perceptible trigger and choose an action or movement up to Speed. Before your next turn you can spend your Reaction just after that trigger or ignore it.',
    'Ready and reactions are not implemented here.',
  ],
  [
    /\bhelp\b/i,
    'To assist an attack, use Help to distract an enemy within 5 feet. The next allied attack roll against it has Advantage until your next turn starts.',
    'Combat Help is not implemented here.',
  ],
  [
    /\b(?:bonus actions?|reactions?)\b/i,
    'A Bonus Action requires a specific feature and is limited to one per turn. A Reaction needs its trigger and refreshes at the start of your turn.',
    'This build has no Bonus Action or Reaction controls.',
  ],
];

export function combatReference(question: string) {
  return topics.flatMap(([matches, rule, implementation]) =>
    matches.test(question)
      ? [{ source: COMBAT_PROVENANCE, rule, ...(implementation ? { implementation } : {}) }]
      : [],
  );
}

import { combatTerms } from '@btb/core';
import { COMBAT_PROVENANCE } from '@btb/rules';

/**
 * Short rules reminders for the question at hand, not a second combat resolver.
 * SRD 5.2.1 pp. 7–17 and Rules Glossary (including Unarmed Strike, p. 190). Implementation notes
 * describe ADR 0035 only. The session, never this text, decides legality and costs.
 */
const unarmed =
  'To shove or grapple with an Unarmed Strike, target a creature within 5 feet and no more than one size larger than you. It chooses a Strength or Dexterity save (DC 8 + your Strength modifier + Proficiency Bonus).';

const topics: readonly [RegExp, string, string?][] = [
  [
    combatTerms.initiative,
    'Initiative is a Dexterity check. Higher totals act first and the order repeats each round.',
  ],
  [
    combatTerms.movement,
    'You can split movement around your action. Dash uses an action to add your current Speed to your movement this turn.',
  ],
  [
    combatTerms.attacks,
    'An attack total meeting AC hits. A natural 1 misses. A natural 20 hits critically. Roll damage dice twice on a critical hit and add modifiers once.',
    'This build uses fixed average damage for stat blocks, even on a critical hit.',
  ],
  [
    combatTerms.advantage,
    'Advantage takes the higher of two d20s and Disadvantage the lower. They cancel each other. Multiple sources of one kind do not stack.',
  ],
  [
    combatTerms.ranged,
    'Beyond normal range you have Disadvantage. Beyond long range you cannot hit. A non-incapacitated enemy within 5 feet who can see you also imposes Disadvantage on ranged attacks.',
    'Close enemies must have a clear path to you.',
  ],
  [
    combatTerms.bloodied,
    'Bloodied means half maximum Hit Points or less. It has no inherent penalty.',
  ],
  [
    combatTerms.speech,
    'Brief speech on your turn is free. Extended communication such as persuasion costs an action.',
    'This build permits dialogue without spending your combat action.',
  ],
  [
    combatTerms.opportunity,
    'When a visible creature leaves your reach, you may spend your Reaction for a melee attack just before it leaves. Teleportation and being moved without spending movement, an action, Bonus Action or Reaction avoid this. Disengage uses an action to prevent these attacks against your movement this turn.',
    'Disengage prevents automatic Opportunity Attacks by visible foes. Players cannot take reactions yet.',
  ],
  [
    combatTerms.shove,
    unarmed +
      ' On a failed save against Shove, you choose to push the target 5 feet away or knock it Prone.',
    'Shove is not implemented here.',
  ],
  [
    combatTerms.grapple,
    unarmed +
      ' Grapple requires a free hand. On a failed save, the target is Grappled and its Speed is 0.',
    'Grapple is not implemented here.',
  ],
  [
    combatTerms.knockout,
    'When a melee attack would reduce a creature to 0 HP, you can instead leave it at 1 HP and Unconscious. It starts a Short Rest and wakes when it finishes, or earlier with healing or a successful DC 10 Wisdom (Medicine) check as an action by another creature.',
    'This build has no nonlethal knockout option. At 0 HP the target goes down.',
  ],
  [
    combatTerms.surrender,
    'Combat ends when one side is defeated, which can include surrender or flight, or when both sides agree to stop.',
    'You can speak, but this build has no surrender action. A request alone does not end the fight.',
  ],
  [
    combatTerms.dodge,
    'Dodge costs an action. Until your next turn starts, attackers you see have Disadvantage against you and you have Advantage on Dexterity saves. Incapacitation or zero Speed ends the benefit.',
    'Dodge is available with an unspent action.',
  ],
  [
    combatTerms.ready,
    'Ready spends your action now. Name a perceptible trigger and choose an action or movement up to Speed. Before your next turn you can spend your Reaction just after that trigger or ignore it.',
    'Ready and reactions are not implemented here.',
  ],
  [
    combatTerms.help,
    'To assist an attack, use Help to distract an enemy within 5 feet. The next allied attack roll against it has Advantage until your next turn starts.',
    'Combat Help needs an ally and a nearby foe.',
  ],
  [
    combatTerms.magic,
    'Spend at most one spell slot per turn. Cantrips cost no slot. A spell uses its listed action or Bonus Action. A ranged spell attack has Disadvantage with a capable enemy within 5 feet who can see you.',
  ],
  [
    combatTerms.bonus,
    'A Bonus Action requires a specific feature and is limited to one per turn. A Reaction needs its trigger and refreshes at the start of your turn.',
    'Use Healing Word or Cunning Action when available. Player reactions are unavailable.',
  ],
];

export function combatReference(question: string) {
  return topics.flatMap(([matches, rule, implementation]) =>
    matches.test(question)
      ? [{ source: COMBAT_PROVENANCE, rule, ...(implementation ? { implementation } : {}) }]
      : [],
  );
}

import { combatTerms, mentionsFamiliar } from '@btb/core';
import { COMBAT_PROVENANCE } from '@btb/rules';

/**
 * Short rules reminders for the question at hand, not a second combat resolver.
 * SRD 5.2.1 pp. 7–17 and Rules Glossary (including Unarmed Strike, p. 190). Implementation notes
 * describe ADR 0035 only. The session, never this text, decides legality and costs.
 */
const unarmed =
  'To shove or grapple with an Unarmed Strike, target a creature within 5 feet and no more than one size larger than you. It chooses a Strength or Dexterity save (DC 8 + your Strength modifier + Proficiency Bonus).';

const combatHelp =
  'Help costs the helper’s action to distract an enemy within 5 feet of the helper. The next allied attack roll against that foe has Advantage until the helper’s next turn starts. The helper cannot use this benefit. To gain Advantage yourself, a different character must Help you.';
const criticalDamage = /\b(?:criticals?|crit|damage|natural 20)\b/i;
const topics: readonly [RegExp, string, string?][] = [
  [
    combatTerms.fighter,
    'Second Wind spends a Bonus Action and one use to regain 1d10 plus Fighter level HP. Action Surge gives a second action except Magic on your turn once per Short or Long Rest. Use only the remaining listed uses.',
  ],
  [
    combatTerms.sneak,
    'Sneak Attack adds damage once per turn on a Finesse or Ranged weapon hit with Advantage, or with a conscious ally within 5 feet of the target and no Disadvantage. A miss leaves it available. Each creature’s turn is a new chance including a qualifying reaction attack. Nick mastery allows the extra Light attack once on your turn without a Bonus Action. Steady Aim spends a Bonus Action before moving, sets Speed to 0 and grants Advantage on the next attack this turn. A Light weapon attack allows a Bonus Action attack with a different Light weapon, without a positive ability modifier on damage.',
  ],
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
    'An attack total meeting AC hits. A natural 1 misses. A natural 20 hits critically.',
  ],
  [
    criticalDamage,
    'Roll damage dice twice on a critical hit and add modifiers once.',
    'This build uses fixed average damage for stat blocks, even on a critical hit.',
  ],
  [
    combatTerms.advantage,
    'Advantage takes the higher of two d20s and Disadvantage the lower. They cancel each other. Multiple sources of one kind do not stack.',
  ],
  [
    combatTerms.ranged,
    'Beyond normal range you have Disadvantage. Beyond long range you cannot hit. A non-incapacitated enemy within 5 feet who can see you also imposes Disadvantage on ranged attacks.',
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
    'Disengage prevents automatic Opportunity Attacks by visible foes. Player reactions cover readied attacks and Shield.',
  ],
  [
    combatTerms.shove,
    unarmed +
      ' On a failed save against Shove, you choose to push the target 5 feet away or knock it Prone.',
    'Choose Shove or Trip under More actions.',
  ],
  [
    combatTerms.grapple,
    unarmed +
      ' Grapple requires a free hand. On a failed save, the target is Grappled and its Speed is 0.',
    'Choose Grapple under More actions. Dragging costs an extra foot per foot, unless the target is Tiny or at least two sizes smaller. Escape uses an action and Athletics or Acrobatics against the escape DC.',
  ],
  [
    combatTerms.knockout,
    'When a melee attack would reduce a creature to 0 HP, you can instead leave it at 1 HP and Unconscious. It starts a Short Rest and wakes when it finishes, or earlier with healing or a successful DC 10 Wisdom (Medicine) check as an action by another creature.',
    'Choose Knock out under More actions with a melee weapon. Recovery from a knockout needs a host ruling.',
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
    'Ready can trigger a weapon attack when a foe moves into reach or just after a foe attacks you.',
  ],
  [combatTerms.helpAdvantage, combatHelp],
  [combatTerms.help, combatHelp, 'Combat Help needs an ally and a nearby foe.'],
  [
    combatTerms.tactics,
    'Search uses Wisdom to notice something. Study uses Intelligence to analyze or recall. Influence depends on whether the creature is willing, hesitant or unwilling. Utilize operates an object.',
    'More actions lets you describe an attempt. Choose a visible target for Influence or a nearby object for Utilize. Spend an action when the check or ruling is committed.',
  ],
  [
    combatTerms.companion,
    'A familiar has its own initiative. It cannot attack. Use its actual movement remaining on the compass. The summoner can give orders within telepathy range. On its turn it can Dash, Dodge or Disengage and end its turn. An owl can fly away without provoking. It disappears at 0 HP.',
  ],
  [
    /\b(?:blindness|deafness|hold person|ray of sickness|blinded|deafened|paraly[sz]ed|poisoned)\b/i,
    'Blindness/Deafness requires a visible target within 120 ft. Choose one condition, Constitution save to resist. Hold Person requires a visible Humanoid within 60 ft and concentration, Wisdom save or Paralyzed. Both allow a repeat save at the end of each affected turn for up to one minute. Ray of Sickness inflicts Poisoned on hit through the end of the caster’s next turn. No repeat save against this poison. Do not infer that a spell landed from its name. Check current conditions.',
  ],
  [
    combatTerms.conditions,
    'Blinded and Deafened automatically fail checks requiring the missing sense. Deafened alone has no effect on attack rolls or sight. Blinded imposes Disadvantage on the creature’s own attacks. Attacks against a Blinded or Paralyzed target have Advantage. Advantage also has other sources, including Help, Guiding Bolt and Steady Aim. Only explain the effect asked about. Poisoned imposes Disadvantage on attacks and ability checks, not saves. Paralyzed prevents acting, reacting, speaking and moving, ends concentration, fails Strength and Dexterity saves and makes hits from within 5 ft critical. Lesser Restoration ends one of these conditions by touch with a Bonus Action and a spell slot.',
  ],
  [
    combatTerms.support,
    'Guidance adds one d4 to checks using a chosen skill while concentrating. Lesser Restoration ends one of Blinded, Deafened, Paralyzed or Poisoned. Protection from Evil and Good consumes Holy Water worth at least 25 GP.',
    'Use only the available spells and legal targets. Explain a missing requirement if listed.',
  ],
  [
    combatTerms.magic,
    'Spend at most one spell slot per turn. Cantrips cost no slot. A spell uses its listed action or Bonus Action. A ranged spell attack has Disadvantage with a capable enemy within 5 feet who can see you.',
  ],
  [
    combatTerms.bonus,
    'A Bonus Action requires a specific feature and is limited to one per turn. A Reaction needs its trigger and refreshes at the start of your turn.',
    'Use a listed Bonus Action when available. Player reactions cover readied attacks and Shield.',
  ],
];

export function combatReference(question: string, familiarTurn = false, form?: string) {
  return topics.flatMap(([matches, rule, implementation]) => {
    if (!matches.test(question)) return [];
    // Questions about Exhaustion and damage need this character's current level.
    // "Damage" alone does not make them questions about a monster's critical hits.
    if (
      matches === criticalDamage &&
      combatTerms.recovery.test(question) &&
      !/\b(?:criticals?|crit|natural 20)\b/i.test(question)
    )
      return [];
    // On the spirit’s turn the projected actions and targets are authoritative.
    // The hero’s generic Help/Dodge availability would preempt those facts.
    const projected =
      (matches === combatTerms.bonus && combatTerms.link.test(question)) ||
      (familiarTurn &&
        (matches === combatTerms.dodge ||
          matches === combatTerms.help ||
          (matches === combatTerms.opportunity && !!form && mentionsFamiliar(question, form))));
    return [
      {
        source: COMBAT_PROVENANCE,
        rule,
        ...(implementation && !projected ? { implementation } : {}),
      },
    ];
  });
}

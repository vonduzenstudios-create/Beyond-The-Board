/** These action names are also everyday English. Match an action request or a
 * question about the rule, not the word in isolation ("Is the porter ready?"). */
function actionQuestion(action: 'help' | 'ready'): RegExp {
  const direct = String.raw`\b(?:i|we) (?:still |also )?(?:use (?:the )?|take (?:the )?)?${action}(?=$|[?.,!;]| (?:if|when|before|after|instead|now|this turn|an? (?:attack|action|spell))\b)`;
  const rule = String.raw`\b(?:(?:how|what) (?:does|is|about)|explain) (?:the )?${action}\b|\b(?:does|is) (?:the )?${action} (?:work|cost|use|available|allowed|possible|implemented)\b|\b${action} action\b`;
  return new RegExp(direct + '|' + rule, 'i');
}

const spiritName = '(?:familiar|owl|bat|cat|frog|hawk|lizard|octopus|rat|raven|spider|weasel)';
const mySpirit = 'my (?:(?:fey|celestial|fiend) )?' + spiritName;
const spiritAct = new RegExp(
  '\\b' +
    mySpirit +
    ' (?:use |take )?(?:the )?(?:help|distract|attack|dash|dodge|disengage|fly|walk|move|leave|retreat)\\b',
);
const pastHelp = new RegExp('^' + mySpirit + ' used help$');
const familiarTiming = new RegExp(
  '^(?:while ' + mySpirit + ' is acting|(?:on|during) ' + mySpirit + "'s turn),? ",
);

/** Only a reference to the owner's own form selects that spirit's movement rules. */
export function mentionsFamiliar(text: string, form?: string): boolean {
  return Array.from(
    text.toLowerCase().matchAll(/\bmy (?:(?:fey|celestial|fiend) )?([a-z]+)\b/g),
  ).some((match) => match[1] === 'familiar' || match[1] === form);
}

/** Single vocabulary for the client, referee routing and SRD reference selection. */
export const combatTerms = {
  hitDice: /\bhit (?:point )?(?:die|dice)\b/i,
  recovery: /\b(?:exhaustion|exhausted|short rest|hit (?:point )?(?:die|dice))\b/i,
  link: new RegExp(
    String.raw`\b(?:touch spells?|shar(?:e|ed|ing) senses|(?:through|via) ${mySpirit}|${mySpirit}(?:'s|’s)? (?:see|hear|senses|eyes|ears|deliver|cast|touch|(?:(?:get|regain|recover|spend|use|have|still have) (?:its |a |the )?)?reaction|blindsight|darkvision))\b`,
    'i',
  ),
  fighter: /\b(?:action surge|second wind)\b/i,
  sneak: /\b(?:sneak attack|steady aim|off[ -]?hand)\b/i,
  initiative: /\binitiative\b/i,
  movement: /\b(?:move|movement|dash|feet|speed)\b/i,
  tactics: /\b(?:search|study|utilize|influence) action\b/i,
  companion: /\b(?:my familiar|find familiar)\b/i,
  conditions:
    /\b(?:blindness|deafness|hold person|ray of sickness|blinded|deafened|paraly[sz]ed|poisoned|my conditions?|conditions? (?:do i have|am i)|what did i cure)\b/i,
  support: /\b(?:guidance spell|cast guidance|lesser restoration|protection from evil and good)\b/i,
  attacks:
    /\b(?:attack rolls?|armor class|armour class|criticals?|crit|damage|natural (?:1|20))\b/i,
  advantage: /\b(?:disadvantage|advantage)\b/i,
  ranged: /\b(?:ranged?|shoot|bow|shortbow|longbow)\b/i,
  bloodied: /\bbloodied\b/i,
  speech: /\b(?:talk(?:ing)?|speak(?:ing)?|shout(?:ing)?|persua(?:de|ding|sion)|influence)\b/i,
  opportunity:
    /\b(?:opportunity|disengage|provoke|back away|move away|retreat|leave (?:its|their|his|her) reach)\b/i,
  shove: /\b(?:shove(?! (?:off|through|open)\b)|shoving)\b/i,
  grapple: /\b(?:grapple|grappling)\b(?! with\b)/i,
  knockout:
    /\b(?:non[ -]?lethal(?:ly)?|knockout|knock (?:out|(?:it|them|him|her|(?:an?|the) [\w -]+) out))\b/i,
  surrender: /\b(?:surrender(?:ing)?|call a truce)\b/i,
  magic: /\b(?:spells?|spellcasting|cantrips?|cast|casting|spellbook)\b/i,
  dodge: /\bdodge\b/i,
  ready: actionQuestion('ready'),
  help: actionQuestion('help'),
  helpAdvantage:
    /\bhelp (?:also )?(?:gives?|grants?|provides?|for) (?:me |an ally )?(?:advantage|it\b.*\badvantage)\b|\badvantage\b.*\bhelp (?:also )?(?:gives?|grants?|provides?)\b/i,
  bonus: /\b(?:bonus actions?|reactions?)\b/i,
} as const;

const startsQuestion =
  /^(?:can|may|could|would|should|does|do|did|is|am|are|why|when|which|how|what|whose|have|will|explain|remind me|were (?:all )?my hit (?:point )?dice (?:restored|replenished|recovered|refilled)(?=$|\?))\b/;
const addressedToGM = /^(?:gm|dm|game master|aldric)[,\s:]+/;

/** Short follow-ups that refer to the player's last attack this turn. */
export const attackResultQuestion =
  /\bdid (?:i (?:hit|miss)(?: (?:it|them|him|her))?|(?:that|it|my attack) (?:hit|miss)|i take it down)(?=\s*[?!.;]|$)/i;

// Ask about an already recorded saving throw, never an order to roll or
// an attempt to rescue someone. Match the whole question before routing.
const saveSubject =
  "(?:it|they|he|she|my target|(?:the|that) [a-z'-]+(?: [a-z'-]+){0,2}|(?:slot|target) #?\\d+)";
const savingThrow =
  '(?:(?:its|their|his|her|the|a) )?(?:repeat )?(?:(?:constitution|wisdom) )?(?:save|saving throw)';
const saveResult = new RegExp(
  '^did ' +
    saveSubject +
    ' (?:save|(?:make|pass|fail|succeed on) ' +
    savingThrow +
    ')(?: again| at the end of (?:its|their|his|her|the) turn)?$' +
    '|^what did ' +
    saveSubject +
    ' roll (?:on|for) ' +
    savingThrow +
    '$' +
    '|^what (?:was|is) the (?:spell )?(?:save )?(?:dc|difficulty class)(?: (?:for|on) (?:that|the) (?:save|saving throw))?$',
);

export function isSaveResultQuestion(text: string): boolean {
  const parts = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .split(/[?.!]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    parts.length > 0 && parts.every((part) => saveResult.test(part.replace(addressedToGM, '')))
  );
}

function asksAboutCombat(part: string): boolean {
  const addressed = part.replace(addressedToGM, '');
  const question = combatTerms.link.test(addressed)
    ? addressed.replace(familiarTiming, '')
    : addressed;
  if (
    saveResult.test(question) ||
    (/^did /.test(question) && attackResultQuestion.test(question)) ||
    (addressedToGM.test(part) &&
      /^did i (?:hit|miss) (?:the |that )?[\p{L}0-9 ·#'-]+$/u.test(question)) ||
    /^(?:who can i hit|which (?:one|foe|enemy) can i hit|can i (?:still )?hit (?:it|them|him|her))(?: from here| again| now)?$/.test(
      question,
    )
  )
    return true;
  if (
    /^who(?:'s| is| are) (?:fighting )?(?:on (?:my|our) side|with (?:me|us)|my allies|our allies)$/.test(
      question,
    )
  )
    return true;
  // A conditional alone could be an order. Require a question after the retreat.
  const leaving =
    /^if (?:i|we) (?:back away|retreat|move away|leave (?:its|their|his|her) reach)(?: now)?,? (?:can|could|will|would|does|do)\b/.test(
      question,
    );
  const aiming =
    /^(?:if i (?:use|take)|i (?:used|took)) steady aim(?: now)?,? (?:can|could|which|what|who|whom|will|would|does|do|how)\b/.test(
      question,
    );
  const shot =
    /^if i shoot\b[^,]*, (?:can|could|will|would|do|does|how)\b/.test(question) &&
    !/\b(?:then|and) (?:attack|shoot|cast|use|move)\b/.test(question);
  if (!startsQuestion.test(question) && !leaving && !aiming && !shot) return false;
  if (!addressedToGM.test(part) && /\b(?:you|your|yours)\b/.test(question)) return false;
  if (/\b(?:talk|speak) (?:with|to)\b|\b(?:ask|call) for help\b/.test(question)) return false;
  if (spiritAct.test(question)) return true;
  if (/\b(?:ready|help)\b/.test(question)) {
    return (
      combatTerms.ready.test(question) ||
      combatTerms.help.test(question) ||
      combatTerms.helpAdvantage.test(question)
    );
  }
  return (
    /^what (?:can|could|should) (?:i|we) do\b/.test(question) ||
    /^what are (?:my|our) options\b/.test(question) ||
    /^how far can (?:i|we) go\b/.test(question) ||
    /\b(?:attacks?|actions?|turn|round|reach|combat|retreat)\b/.test(question) ||
    Object.values(combatTerms).some((term) => term.test(question))
  );
}

// A pronoun can refer to the dice just mentioned. Accept only the question,
// never "I spend one" or a new order after it.
function hitDieFollowUp(first: string, next: string): boolean {
  return (
    combatTerms.hitDice.test(first) &&
    (/^(?:can|could|may) i (?:spend|use|roll) (?:one|it|them)(?: now| right now| yet)?$/.test(
      next,
    ) ||
      /^how (?:many (?:hp|hit points)|much) (?:can|could|would) (?:that|it|one) heal$/.test(next))
  );
}

/** Only whole questions are safe for a consequence-free answer. "Can I attack if
 * I move?" stays hypothetical. A fresh declaration must reach the ordinary GM path. */
export function isCombatQuestion(text: string): boolean {
  const request = text.trim().toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ');
  const parts = request
    // Keep "Aldric, I used ..." together. A later comma followed by a
    // declaration must still split off a new order.
    .replace(addressedToGM, 'gm ')
    .split(/[?!;.]+|(?:,|\b(?:and|then))\s+(?=(?:then\s+)?(?:i|we)\b)/)
    .map((part) => part.trim().replace(/^(?:and |then )+/, ''))
    .filter(Boolean);
  // A description in the past tense is not a new order. Keep short targeting
  // follow-ups with their question, never with a subsequent attack.
  const opening = parts[0]?.replace(addressedToGM, '');
  if (
    parts.length > 1 &&
    opening &&
    (pastHelp.test(opening) || /^i (?:used|took) steady aim$/.test(opening))
  )
    parts.shift();
  return (
    parts.length > 0 &&
    parts.every(
      (part, i) =>
        asksAboutCombat(part) ||
        (i === 1 && hitDieFollowUp(parts[0]!, part)) ||
        (i > 0 &&
          /^(?:which target|which one|who can it target|why|why not|how many (?:d20s|dice) do i roll)$/.test(
            part,
          )),
    )
  );
}

/** Two separate rules questions can share the same camp snapshot. Keep this
 * narrower than general dialogue. A new action still needs adjudication. */
function recoveryFollowUp(first: string, next: string): boolean {
  if (!combatTerms.recovery.test(first) || !startsQuestion.test(next)) return false;
  if (
    [first, next].some(
      (part) =>
        /\b(?:you|your|yours|then)\b/.test(part) ||
        /(?:\band |,\s*)(?:spend|use|roll|begin|start|finish|attack|cast|move)\b/.test(part),
    )
  )
    return false;
  return (
    combatTerms.recovery.test(next) ||
    (/\b(?:exhaustion|exhausted)\b/.test(first) &&
      /^what penalties do (?:i|we) (?:still )?have(?: now)?$/.test(next))
  );
}

/** A question to the table, never an instruction or dialogue addressed to an NPC. */
export function isExtendedQuestion(text: string, familiarForm?: string): boolean {
  const line = text
    .trim()
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(addressedToGM, '')
    // A reported interruption is context for a question, never an order to
    // add time. Only the Rest control records an interruption.
    .replace(
      /^(?:i've|i have|we've|we have) had (?:an?|one|two|three|four|\d+) interruptions?[.,] +(?=(?:can|may|could|do|does|what|how|when) )/,
      '',
    )
    // Players often give their slot count before asking. Only strip this
    // declarative fact, never a casting order or arbitrary preceding dialogue.
    .replace(
      /^(?:i (?:still )?have|there(?:'s|’s| is| are)(?: still)?) (?:a|one|two|three|four|[1-4]) (?:level (?:one|two|three|four|five|[1-5]) )?(?:spell )?slots?(?: left)?[.,] +/,
      '',
    )
    .replace(
      /^(?:after|before|during) (?:that |this |a |my )?long rest,? (?=(?:can|may|could|do|does|what|how|when) )/,
      '',
    );
  // A second verb can share the opening question's subject ("Can I
  // dismiss and recall ...?"). A new subject or a separate imperative
  // still goes through the ordinary declaration path.
  const sharedSubject =
    /^(?:(?:how|when|where|why) )?(?:can|could|may|should|would|do|did|will) (?:i|we)\b/.test(line);
  const ownForm =
    !!familiarForm &&
    (addressedToGM.test(text.trim().toLowerCase()) || !/\b(?:you|your|yours)\b/.test(line)) &&
    mentionsFamiliar(line, familiarForm);
  const [first, followUp, ...more] = line.replace(/\?$/, '').split(/\?\s*/);
  return (
    (startsQuestion.test(line) || /^where(?:'s| is| can) /.test(line)) &&
    (ownForm ||
      ((addressedToGM.test(text.trim().toLowerCase()) || !/\b(?:you|your|yours)\b/.test(line)) &&
        (combatTerms.recovery.test(line) || combatTerms.link.test(line))) ||
      /\b(?:prayer of healing|(?:find|my) familiar|mending|long rest|prepare spells|my incense)\b/.test(
        text.toLowerCase(),
      )) &&
    !/(?:\b(?:then|and)\s+|,\s*)(?:i|we)\b/.test(line) &&
    ((sharedSubject && (!line.includes(',') || line.endsWith('?'))) ||
      !/(?:\b(?:then|and) |,\s*)(?:cast|use|send|dismiss|recall|move|attack|begin|finish|cancel|resume)\b/.test(
        line,
      )) &&
    (!/[?!.;]\s*\w/.test(line) ||
      (!!followUp &&
        !more.length &&
        !/[!.;]/.test(line) &&
        (hitDieFollowUp(first!, followUp) || recoveryFollowUp(first!, followUp))))
  );
}

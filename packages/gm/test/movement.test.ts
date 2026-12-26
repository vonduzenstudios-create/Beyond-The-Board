import { isCombatQuestion, isExtendedQuestion } from '@btb/core';
import { extendedSpellFacts } from '../src/narration';
import { combatReference } from '../src/combat-reference';
import { expect, it } from 'vitest';
import { movementOptions, turnSpells, slotGuidance } from '../src/context';

it('distinguishes Speed zero from exhausted movement without generating a GM answer', () => {
  const spent = { speedFeet: 30, movementLeftFeet: 0, actionUsed: false, cunningAction: true };
  expect(movementOptions({ ...spent, speedFeet: 0 })).toMatchObject({
    availableDash: null,
    canMoveNow: false,
  });
  expect(movementOptions(spent)).toMatchObject({ availableDash: 'Dash', canMoveNow: false });
  expect(movementOptions({ ...spent, actionUsed: true }).availableDash).toBe('Bonus Dash');
  expect(movementOptions({ ...spent, actionUsed: true, bonusUsed: true }).availableDash).toBeNull();
  expect(movementOptions({ ...spent, movementLeftFeet: 10 }).canMoveNow).toBe(true);
});
it('keeps current public spell results for Aldric without earlier turns, other actors or concealed targets', () => {
  const entry = {
    seq: 5,
    holder: { kind: 'party' as const },
    item: {
      kind: 'combat-action' as const,
      creatureId: 'hero',
      label: 'casts Lesser Restoration · ends blinded on',
      targetId: 'hero',
    },
  };
  const entries = [
    entry,
    { ...entry, seq: 4 },
    { ...entry, item: { ...entry.item, targetId: 'hidden' } },
    { ...entry, item: { ...entry.item, creatureId: 'other' } },
    { ...entry, holder: { kind: 'character' as const, characterId: 'hero' } },
  ];
  expect(turnSpells(entries, 'hero', 4, new Map([['hero', 'Cleric']]))).toEqual([
    'casts Lesser Restoration · ends blinded on Cleric',
  ]);
});
it('distinguishes an available Action cantrip from spending another slot', () => {
  expect(slotGuidance(['Fire Bolt']).canCastNow).toContain('Fire Bolt');
  expect(slotGuidance([]).canCastNow).toBeUndefined();
});
it('preserves live condition questions while retaining the average-damage qualification for critical hits', () => {
  const reference = combatReference(
    'Is the rat Deafened and does that give me Advantage on attack rolls?',
  );
  expect(reference.some((r) => r.rule.includes('Deafened'))).toBe(true);
  expect(reference.some((r) => r.rule.includes('Constitution save'))).toBe(true);
  expect(
    reference.some((r) => r.rule.includes('Blinded or Paralyzed') && r.rule.includes('Help')),
  ).toBe(true);
  expect(reference.some((r) => r.implementation)).toBe(false);
  expect(
    combatReference('How much damage on a critical hit?').some((r) =>
      r.implementation?.includes('fixed average'),
    ),
  ).toBe(true);
});
it('routes a question about multiple sources of Advantage to the referee without misreading a plea for help', () => {
  const question =
    'Aldric, is Blindness the only way to get Advantage on attack rolls, or do Paralyzed and Help also grant it?';
  expect(isCombatQuestion(question)).toBe(true);
  expect(isCombatQuestion('Does Help grant Advantage?')).toBe(true);
  expect(isCombatQuestion('Will the porter help me?')).toBe(false);
  expect(
    combatReference(question).some(
      (r) =>
        r.rule.includes('next allied attack roll') &&
        r.rule.includes('helper cannot use this benefit'),
    ),
  ).toBe(true);
  expect(combatReference(question).some((r) => r.implementation)).toBe(false);
});

it('allows a slot count before a Prayer question without dropping a declaration', () => {
  const question = 'Could I get Prayer of Healing twice on myself today?';
  expect(isExtendedQuestion('Aldric, I have two level two slots. ' + question)).toBe(true);
  expect(isExtendedQuestion("Aldric, there's still a slot left. " + question)).toBe(true);
  expect(isExtendedQuestion('I cast Prayer of Healing. ' + question)).toBe(false);
  expect(isExtendedQuestion('I have 2 slots. ' + question + ' I cast it.')).toBe(false);
  expect(isExtendedQuestion('I have 2 slots. I cast Prayer of Healing.')).toBe(false);
});

it('recognizes the owner’s current form and reported interruptions without swallowing orders', () => {
  expect(isExtendedQuestion("Aldric, where's my owl now?", 'owl')).toBe(true);
  expect(isExtendedQuestion('Where is my owl?', 'cat')).toBe(false);
  expect(isExtendedQuestion('Aldric, where is my owl? I move east.', 'owl')).toBe(false);
  expect(isExtendedQuestion('Can I recall my owl, then I cast Fire Bolt?', 'owl')).toBe(false);
  expect(isExtendedQuestion('Can I recall my cat?', 'cat')).toBe(true);
  expect(isExtendedQuestion('Are you afraid of my cat?', 'cat')).toBe(false);
  expect(isExtendedQuestion('Where is my cat, then send it west?', 'cat')).toBe(false);
  expect(isExtendedQuestion('Aldric, can you tell me where my cat is?', 'cat')).toBe(true);
  expect(
    isExtendedQuestion("Aldric, I've had two interruptions. How long is my Long Rest now?"),
  ).toBe(true);
  expect(isExtendedQuestion("I've had two interruptions. I finish my Long Rest.")).toBe(false);
  expect(isExtendedQuestion('Can I dismiss and recall my familiar without incense?')).toBe(true);
  expect(isExtendedQuestion('How do I resume my Long Rest and finish it?')).toBe(true);
  expect(isExtendedQuestion('Can I dismiss and then recall my owl?', 'owl')).toBe(true);
  expect(isExtendedQuestion('Can I dismiss my familiar, then recall it.')).toBe(false);
  expect(isExtendedQuestion('Can I dismiss my familiar, then recall it?')).toBe(true);
  expect(isExtendedQuestion('Can I resume my Long Rest and I finish it.')).toBe(false);
});
it('distinguishes asking about Steady Aim from using it or declaring an attack', () => {
  for (const text of [
    'Aldric, if I use Steady Aim now, which weapons can I use for Sneak Attack and on whom?',
    'If I take Steady Aim, can I still move?',
    'I used Steady Aim. Can I move or shoot, and who can I Sneak Attack now?',
    'Aldric, I used Steady Aim. Can I still shoot?',
    'Aldric, can I use Steady Aim for a shortbow shot at the wolf next to me? How many d20s do I roll?',
    'Aldric, I used Steady Aim. If I shoot the farther wolf with my shortbow, do I get Advantage and Sneak Attack? Why?',
  ])
    expect(isCombatQuestion(text), text).toBe(true);
  for (const text of [
    'I use Steady Aim. Can I attack?',
    'Aldric, I use Steady Aim, then I attack.',
    'Aldric, I used Steady Aim. Can I attack? I attack now.',
    'I used Steady Aim. I attack slot two.',
    'If I use Steady Aim, I shoot the wolf.',
    'If I use Steady Aim, can I hit? Then I shoot.',
    'If I shoot the wolf, I use Steady Aim.',
    'If I shoot the wolf, do I roll with Advantage? I shoot now.',
    'How many dice do I roll?',
    'Why?',
  ])
    expect(isCombatQuestion(text), text).toBe(false);
});
it('recognizes whole saving throw questions without swallowing an order or rescue attempt', () => {
  for (const text of [
    'Aldric, did my target save?',
    'Did it save? What was the DC?',
    'What did that giant rat roll on its saving throw?',
    'Did slot 2 make its save?',
    'Did it pass its Constitution saving throw?',
    'Did it save at the end of its turn?',
  ])
    expect(isCombatQuestion(text), text).toBe(true);
  for (const text of [
    'I save the prisoner.',
    'Did he save my friend?',
    'Did the guard resist?',
    'Did my target save? I open the door.',
    'Did it save, then I open the door?',
    'Can you save the boy?',
  ])
    expect(isCombatQuestion(text), text).toBe(false);
});
it('uses active familiar options for Dodge and Help and preserves other restrictions', () => {
  const question = 'Can I Help? Can I Dodge?';
  expect(combatReference(question).filter((r) => r.implementation)).toHaveLength(2);
  const active = combatReference(question, true);
  expect(active).toHaveLength(2);
  expect(active.some((r) => r.implementation)).toBe(false);
  expect(combatReference('Can I Ready?', true).some((r) => r.implementation)).toBe(true);
  expect(isCombatQuestion('Aldric, my owl used Help. Can my familiar attack or Dodge now?')).toBe(
    true,
  );
  expect(isCombatQuestion('Can my owl use Help? I attack the foe.')).toBe(false);
  expect(isCombatQuestion('Aldric, my bat used Help. Can my familiar Dodge?')).toBe(true);
  expect(isCombatQuestion('My cat used Help. I attack with my sword.')).toBe(false);
  const retreat = 'Can my bat fly away without provoking an Opportunity Attack?';
  expect(combatReference(retreat, true, 'bat').some((r) => r.implementation)).toBe(false);
  expect(combatReference(retreat, false, 'bat').some((r) => r.implementation)).toBe(true);
  expect(combatReference(retreat, true, 'owl').some((r) => r.implementation)).toBe(true);
  expect(combatReference('Can I Disengage?', true, 'bat').some((r) => r.implementation)).toBe(true);
});
it('distinguishes a restored Magic Initiate use from replacement incense', () => {
  const spell = { name: 'Find Familiar', slots: [1], unavailable: 'Requires incense.' };
  expect(extendedSpellFacts(spell)).toEqual(spell);
  const facts = extendedSpellFacts({ ...spell, freeInitiate: true });
  expect(facts).toMatchObject(spell);
  expect(facts.magicInitiate).toMatch(/no spell slot.*consumes the material/);
});
it('keeps two related recovery questions together without swallowing a declaration', () => {
  for (const line of [
    'Aldric, did my Short Rest remove any Exhaustion? How much can one Hit Die heal?',
    'Can I spend any more Hit Dice? Does Exhaustion change how many I have?',
    'What is my Exhaustion level now? What penalties do I still have?',
    'What is my Exhaustion level now? Were my Hit Dice restored?',
    'Aldric, what if I spend another Hit Die now? How many hit points could that heal?',
    'How much can I heal with a Hit Die? How many Hit Dice do I have left?',
  ]) {
    expect(isExtendedQuestion(line), line).toBe(true);
  }
  for (const line of [
    'Can I spend a Hit Die? I begin a Short Rest.',
    'Can I spend a Hit Die? How many hit dice do I have, then I spend one?',
    'Can I spend a Hit Die? How many hit dice do you have?',
    'Aldric, how many Hit Dice remain? Can I rest with you if I have Exhaustion?',
    'Can I spend a Hit Die? How many Hit Dice are left, spend one?',
    'Can I spend a Hit Die? How many Hit Dice are left and roll one?',
    'Am I exhausted? What did I promise you?',
    'How many Hit Dice are left? Can I take a Short Rest? I attack.',
    'Aldric, am I exhausted? Hilda, can you help?',
    'How was your day? How many Hit Dice do I have?',
    'Can I spend a Hit Die? What penalties do I still have?',
    'Were my Hit Dice restored? I spend one.',
    'Were my Hit Dice restored, then roll one?',
    'How much can one Hit Die heal? How many HP could that heal, then I spend it?',
    'Can I take a Short Rest? How many HP could that heal?',
    'How much can one Hit Die heal? Can I cast Cure Wounds?',
  ]) {
    expect(isExtendedQuestion(line), line).toBe(false);
  }
});

it('routes familiar and recovery questions to the referee without taking an action or diverting dialogue', () => {
  for (const question of [
    'What can I hear through my owl?',
    'How many Hit Dice can I spend?',
    'Were all my Hit Dice restored?',
    'Aldric, how many Hit Dice do I have left? Can I spend one now?',
    'Can my familiar deliver a Touch spell?',
    'How does Exhaustion affect my speed?',
  ]) {
    expect(isExtendedQuestion(question, 'owl')).toBe(true);
    expect(isCombatQuestion(question)).toBe(true);
  }
  expect(isExtendedQuestion('Are you exhausted?', 'owl')).toBe(false);
  expect(isExtendedQuestion('Can I rest? I spend a Hit Die.')).toBe(false);
  expect(isExtendedQuestion('How many Hit Dice are left? I spend one now.')).toBe(false);
  expect(isExtendedQuestion('How many Hit Dice are left? Can I spend one? I attack.')).toBe(false);
  expect(isCombatQuestion('I cast Cure Wounds through my owl.')).toBe(false);
  expect(isCombatQuestion('How many Hit Dice are left? I spend one now.')).toBe(false);
  expect(isCombatQuestion('Can I attack? Can I spend one now?')).toBe(false);
  expect(isCombatQuestion('How many Hit Dice are left? Can I spend one? I attack.')).toBe(false);
  expect(isCombatQuestion('Aldric, while my owl is acting can I still see through my owl?')).toBe(
    true,
  );
  expect(isCombatQuestion("On my bat's turn, do I still share senses?")).toBe(true);
  expect(isCombatQuestion('While my owl is acting I cast a Touch spell.')).toBe(false);
  expect(isCombatQuestion('On my bat’s turn, do I still share senses? I attack.')).toBe(false);
});
it('keeps overlapping familiar and fatigue questions on their projected rules path', () => {
  for (const question of [
    'Does my Exhaustion affect Sneak Attack damage?',
    'Does seeing through my owl take a Bonus Action?',
    'When does my familiar’s Reaction come back?',
    'When does my owl get its Reaction back?',
    'Does my cat still have a Reaction?',
  ]) {
    expect(isCombatQuestion(question)).toBe(true);
    expect(combatReference(question).some((r) => r.implementation)).toBe(false);
  }
  expect(
    combatReference('Does Exhaustion double damage on a critical hit?').some(
      (r) => r.implementation,
    ),
  ).toBe(true);
});

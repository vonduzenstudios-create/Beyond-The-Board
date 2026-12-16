import { describe, expect, it } from 'vitest';
import { affirmativeAction, plainlyTakes, plainRequest } from '../src/affirmative';

/**
 * The narrow reading that lets an authored interaction run without the GM (R3 review): one
 * affirmative action, its main verb first, and what that verb acts on. Plain grammar only.
 */
describe('affirmativeAction', () => {
  const winch = { names: ['winch', 'crank'], aimed: false };

  it('reads the main verb and what it acts on', () => {
    expect(affirmativeAction('I oil the winch.')).toEqual({ verb: 'oil', object: 'the winch' });
    expect(affirmativeAction('Carefully, I heave on the crank!')).toEqual({
      verb: 'heave',
      object: 'the crank',
    });
    expect(affirmativeAction("Let me try to pick the strongbox's lock with my tools")).toEqual({
      verb: 'pick',
      object: "the strongbox's lock",
    });
    expect(affirmativeAction('/me quietly bribes the guard with five silver')).toEqual({
      verb: 'bribes',
      object: 'the guard',
    });
  });

  it('leaves examining, searching, weighing, phrasal verbs, negation and two actions to the GM', () => {
    const verbs = ['oil', 'force', 'heave', 'pick'];
    for (const text of [
      'I inspect the winch for traces of oil.',
      'I look around the winch for some oil.',
      'I consider whether to force the winch.',
      "I don't oil the winch.",
      'I never force the winch.',
      'I examine the winch.',
      'I oil my boots and then heave on the winch.',
      'I oil the hinge, then the winch.',
      'I oil the winch if the guard gives me permission.',
      'I oil the winch when the guard looks away.',
      'Once the guard is asleep I heave on the winch.',
      'I force the winch unless someone objects.',
      'I oil the winch as long as nobody is watching.',
    ]) {
      const action = affirmativeAction(text);
      expect(action && plainlyTakes(action, verbs, winch), text).toBeFalsy();
    }
    expect(affirmativeAction('I pick up my belongings beside the strongbox.')).toBeUndefined();
  });

  it('names the subject in what the verb acts on, or aims at it and names nothing else', () => {
    const take = (text: string, aimed: boolean) =>
      plainlyTakes(affirmativeAction(text)!, ['oil', 'pick'], { ...winch, aimed });
    expect(take('I oil the winch.', false)).toBe(true);
    expect(take('I oil it.', true)).toBe(true);
    expect(take('I oil them.', true)).toBe(true);
    expect(take('I oil the gears.', true)).toBe(false);
    expect(take('I oil the hinges on the nearby cabinet.', true)).toBe(false);
    expect(take('I oil the gears.', false)).toBe(false);
    expect(take('I oil my boots.', true)).toBe(false);
    expect(take('I oil the strongbox.', true)).toBe(false);
    expect(take('I oil the boots beside the winch.', false)).toBe(false);
  });
});

/** Escort requests in dialogue (ADR 0024 R6 review): asked plainly, or not at all. */
describe('plainRequest', () => {
  const come = ['come with', 'follow me', 'follow us'];
  const stay = ['wait here', 'stay here', 'stop following'];

  it('reads imperatives, polite questions, reports, wishes and offers as requests', () => {
    for (const text of [
      'Come with me, please.',
      'Please follow me.',
      'Follow me, friend.',
      'Could you come with me?',
      'Would you please follow us?',
      "Won't you come with me?",
      'Come with me, will you?',
      'Do you want to come with us?',
      'I ask the guard to follow me.',
      'I quietly beckon the old man to come with me.',
      'I want you to come with me.',
      'Thank you, friend. Come with me now.',
      'Come with me. Follow me closely.',
    ]) {
      expect(plainRequest(text, come), text).toBe('request');
    }
    for (const text of [
      'Wait here for me.',
      'Would you wait here?',
      'You can stop following me now.',
      'I tell her to stay here until I return.',
    ]) {
      expect(plainRequest(text, stay), text).toBe('request');
    }
  });

  it('leaves negated, conditional and asked-about phrases unclear', () => {
    for (const text of [
      'Please do not follow me.',
      'Never follow me again.',
      'What happens if you follow me?',
      'Follow me if the way is clear.',
      'Once the gate opens, come with me.',
      'Why would you come with me?',
      'Did you follow me here?',
      'Follow me?',
      'I wonder whether you would come with me.',
      'Follow me and hand me the key.',
      'Follow me. Why would you come with us?',
    ]) {
      expect(plainRequest(text, come), text).toBe('unclear');
    }
    for (const text of [
      "Don't stay here.",
      'Wait here when the bell rings.',
      'Why did you stop following me?',
    ]) {
      expect(plainRequest(text, stay), text).toBe('unclear');
    }
  });

  it('asks only the right person: the one spoken to comes, the speaker offers', () => {
    const offer = ['escort you', 'lead you', 'take you home'];
    for (const text of ['Let me take you home.', 'May I escort you?', "I'll lead you out."]) {
      expect(plainRequest(text, offer, 'speaker'), text).toBe('request');
    }
    for (const text of ['Take you home.', 'Could you take you home?']) {
      expect(plainRequest(text, offer, 'speaker'), text).toBe('unclear');
    }
    for (const text of ['Can I follow me?', 'I will wait here.', 'Let me wait here.']) {
      expect(plainRequest(text, [...come, ...stay]), text).toBe('unclear');
    }
    expect(plainRequest('Come along.', ['come along'])).toBe('request');
    expect(plainRequest('Come along with the scout.', ['come along'])).toBe('unclear');
    expect(plainRequest('Come along with me.', ['come along'])).toBe('request');
    // The phrase names its leader: other leaders are not the phrase at all.
    for (const text of ['Can I come with you?', 'Could you come with the scout?']) {
      expect(plainRequest(text, ['come with me', 'come with us']), text).toBeUndefined();
    }
  });

  it('says nothing about words that name no phrase', () => {
    expect(plainRequest('Thank you for your help.', come)).toBeUndefined();
    expect(plainRequest('I follow the corridor.', come)).toBeUndefined();
    expect(plainRequest('Follow meadow paths.', come)).toBeUndefined();
  });
});

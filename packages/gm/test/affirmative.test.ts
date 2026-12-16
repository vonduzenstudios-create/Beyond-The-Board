import { describe, expect, it } from 'vitest';
import { affirmativeAction, plainlyTakes } from '../src/affirmative';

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

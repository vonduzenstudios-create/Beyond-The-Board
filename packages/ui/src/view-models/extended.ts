import { FamiliarSchema, type ExtendedChoice, type PlayerView } from '@btb/protocol';
import type { CommandOf } from '@btb/protocol';
type CombatOrder = {
  kind: 'combat';
  label: string;
  command?: Omit<CommandOf<'BeginCasting'>, 'id'> | Omit<CommandOf<'FinishCasting'>, 'id'>;
};

/** Full declarations only. A question, a negation or an ambiguous name never spends anything. */
export function extendedOrder(line: string, view: PlayerView): CombatOrder | undefined {
  const characterId = view.you.characterIds[0];
  const book = view.extendedBooks?.find((b) => b.characterId === characterId);
  if (!book || !characterId || line.includes('?')) return;
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const pending = book.pending;
  if (pending && /^(finish|cancel) (?:my )?(?:casting|spell)$/.test(line)) {
    const complete = line.startsWith('finish');
    return {
      kind: 'combat',
      label: complete ? 'Confirm ' + pending.minutes + ' uninterrupted minutes' : 'Cancel casting',
      command: {
        type: 'FinishCasting',
        payload: { characterId, castingId: pending.castingId, complete },
      },
    };
  }
  const match = /^(?:cast|casting) (mending|prayer of healing|find familiar)(?: (.*))?$/.exec(line);
  if (!match) return;
  if (pending) return wait('Finish or cancel the current casting in Spells.');
  const option = book.spells.find((s) => s.name.toLowerCase() === match[1]);
  if (!option || option.unavailable)
    return wait(option?.unavailable ?? 'That spell is not prepared.');
  const start = (choice: ExtendedChoice): CombatOrder => ({
    kind: 'combat',
    label: 'Begin ' + option.name + ' · confirm completion in Spells',
    command: { type: 'BeginCasting', payload: { characterId, seq: view.seq, choice } },
  });
  const tail = match[2] ?? '';
  if (option.id === 'prayer-of-healing') {
    const on = /^(?:on |for )(.+?)(?: at level ([2-9]))?$/.exec(tail);
    if (!on) return wait('Name up to five allies or choose them in Spells.');
    const level = Number(on[2] ?? option.slots[0]);
    if (!option.slots.includes(level)) return wait('Choose an available spell slot.');
    const targets: string[] = [];
    for (const name of on[1]!.split(/,\s*(?:and )?| and /)) {
      const choices = option.targets?.filter((id) => {
        if (['me', 'myself', 'self'].includes(name)) return id === characterId;
        const full = view.creatures.find((c) => c.entityId === id)?.name.toLowerCase();
        return full === name || full?.split(' ')[0] === name;
      });
      if (choices?.length !== 1 || targets.includes(choices[0]!) || targets.length >= 5)
        return wait('Choose distinct eligible party members within 30 ft in Spells.');
      targets.push(choices[0]!);
    }
    return start({ spellId: 'prayer-of-healing', targets, level });
  }
  if (option.id === 'mending') {
    const m =
      /^on (?:a |the |my )?(\d{1,2})[ -](?:in|inch|inches) (?:break|tear|split) (?:in|on) (.{1,100})$/.exec(
        tail,
      );
    if (!m || !Number(m[1]) || Number(m[1]) > 12 || /\b(?:then|and|if|unless)\b/.test(tail))
      return wait(
        'Describe one break of 1–12 inches in Spells, or say “I cast Mending on a 3-inch tear in my cloak.”',
      );
    return start({ spellId: 'mending', repair: m[2]!, inches: Number(m[1]) });
  }
  const f = /^(?:(as a ritual) )?(?:for |to summon )(?:a |an )?(\w+) (\w+)$/.exec(tail);
  const familiar = FamiliarSchema.safeParse({ spirit: f?.[2], form: f?.[3] });
  if (!familiar.success) return wait('Choose a spirit and form in Spells.');
  return start({ spellId: 'find-familiar', ritual: !!f?.[1], familiar: familiar.data });
}

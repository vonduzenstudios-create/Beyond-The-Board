import { FamiliarSchema, type Camp, type ExtendedChoice, type PlayerView } from '@btb/protocol';
import { hitDieHealing } from '@btb/rules';
import type { CommandOf } from '@btb/protocol';
type CombatOrder = {
  kind: 'combat';
  label: string;
  command?:
    | Omit<CommandOf<'BeginCasting'>, 'id'>
    | Omit<CommandOf<'FinishCasting'>, 'id'>
    | Omit<CommandOf<'LongRest'>, 'id'>
    | Omit<CommandOf<'Recover'>, 'id'>
    | Omit<CommandOf<'FamiliarOrder'>, 'id'>;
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
    label:
      'Begin ' +
      option.name +
      (choice.spellId === 'prayer-of-healing'
        ? ' · Level ' +
          choice.level +
          ' · ' +
          choice.targets
            .map((id) => view.creatures.find((c) => c.entityId === id)?.name ?? 'Ally')
            .join(', ')
        : '') +
      ' · confirm completion in Spells',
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
  if (option.ritualOnly && !f?.[1])
    return wait('Choose Ritual in Spells or specify “as a ritual” to read from your spellbook.');
  return start({ spellId: 'find-familiar', ritual: !!f?.[1], familiar: familiar.data });
}

/** Only an empty field requests a virtual roll. Preserve unfinished input for correction. */
export function hitDiePreview(
  { constitution, missing }: Pick<NonNullable<Camp['recovery']>, 'constitution' | 'missing'>,
  die: number,
  entry = '',
) {
  const manual = entry === '' ? undefined : Number(entry);
  if (manual !== undefined && (!/^\d+$/.test(entry) || manual < 1 || manual > die)) return;
  const low = hitDieHealing(manual ?? 1, constitution, missing);
  const high = hitDieHealing(manual ?? die, constitution, missing);
  const label =
    (manual === undefined ? 'Virtual roll' : 'Own roll ' + manual) +
    ' · Restore ' +
    (low === high ? low : low + '–' + high) +
    ' HP';
  return { manual, label };
}

/** Consequences already visible to the character spending the rest. */
export function longRestChanges(camp: Camp, temporaryHp = 0): string {
  const spent = camp.recovery?.dice.reduce((n, d) => n + d.count - d.left, 0) ?? 0;
  const exhaustion = camp.recovery?.exhaustion ?? 0;
  return [
    temporaryHp > 0 && temporaryHp + ' temporary HP expire',
    spent > 0 && 'Restore ' + spent + (spent === 1 ? ' Hit Die' : ' Hit Dice'),
    exhaustion > 0 && 'Exhaustion ' + exhaustion + ' → ' + (exhaustion - 1),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** No purchases, rest completion after a cooldown, or target guesses from ambiguous speech. */
export function campOrder(line: string, view: PlayerView): CombatOrder | undefined {
  const characterId = view.companions?.find((c) => c.turn)?.characterId ?? view.you.characterIds[0];
  if (!characterId || line.includes('?')) return;
  const camp = view.camps?.find((c) => c.characterId === characterId);
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const short =
    /^(?:(take|begin|start|finish|complete|cancel|stop) (?:a |my |the )?)?short rest$/.exec(line);
  const spend =
    /^(?:spend|roll|use) (?:a |one |my |1 )?(?:d(6|8|10|12) )?hit (?:point )?(?:die|dice)$/.exec(
      line,
    );
  if (short || spend) {
    if (!camp?.recovery) return wait('Rest between encounters with at least 1 HP.');
    const info = camp.recovery;
    const base = { characterId, seq: view.seq };
    if (spend) {
      if (info.short !== 'spending')
        return wait('Finish a Short Rest first, then spend Hit Dice in Rest.');
      if (!info.missing) return wait('Already at full HP.');
      const choices = info.dice.filter((d) => d.left && (!spend[1] || d.die === Number(spend[1])));
      const die = choices[0]?.die;
      if (choices.length !== 1 || !(die === 6 || die === 8 || die === 10 || die === 12))
        return wait('Pick an available Hit Die in Rest.');
      return {
        kind: 'combat',
        label:
          'Spend 1d' +
          die +
          ' · ' +
          hitDiePreview(info, die)!.label +
          ' · To enter your own roll, use Rest.',
        command: { type: 'Recover', payload: { ...base, action: 'spend', die } },
      };
    }
    const action = /^(finish|complete)$/.test(short?.[1] ?? '')
      ? 'finish'
      : /^(cancel|stop)$/.test(short?.[1] ?? '')
        ? 'cancel'
        : 'begin';
    if (action === 'begin' ? !!(camp.pending || info.short) : info.short !== 'resting')
      return wait('Check your current rest in Rest.');
    return {
      kind: 'combat',
      label:
        action === 'finish'
          ? 'Confirm one uninterrupted hour'
          : action === 'begin'
            ? 'Begin Short Rest'
            : 'Cancel Short Rest',
      command: { type: 'Recover', payload: { ...base, action } },
    };
  }
  const rest =
    /^(?:(take|begin|start|finish|complete|cancel|stop) (?:a |my |the )?long rest|long rest|(finish|cancel) resting)$/.exec(
      line,
    );
  if (rest) {
    const verb = rest[1] ?? rest[2];
    const action =
      verb === 'finish' || verb === 'complete'
        ? 'finish'
        : verb === 'stop' || verb === 'cancel'
          ? 'cancel'
          : 'begin';
    if (!camp) return wait('Rest between fights with at least 1 HP.');
    if (camp.recovery?.short === 'resting') return wait('Finish or cancel your Short Rest first.');
    if (camp.pending?.interrupted && action === 'finish')
      return wait('Resume the interrupted Long Rest in Rest before finishing.');
    if (action === 'begin' && camp.rested)
      return wait('Confirm in Rest that 16 hours have passed since your previous Long Rest.');
    if (action === 'begin' ? camp.pending : !camp.pending)
      return wait('Check your current Long Rest in Rest.');
    const hero = view.creatures.find(
      (c) => c.entityId === characterId && c.controlledBy === view.you.playerId,
    );
    const edits =
      camp.practice && camp.preparation
        ? 'weapon and spell'
        : camp.practice
          ? 'weapon'
          : camp.preparation
            ? 'spell'
            : undefined;
    return {
      kind: 'combat',
      label: [
        action === 'begin'
          ? 'Begin Long Rest · ' + camp.hours + ' hours'
          : action === 'finish'
            ? 'Confirm ' + camp.pending!.hours + ' hours and recover'
            : 'Cancel Long Rest',
        action !== 'cancel' && longRestChanges(camp, hero?.temporaryHp),
        action === 'finish' && edits && 'Finish in Rest to apply ' + edits + ' changes.',
      ]
        .filter(Boolean)
        .join(' · '),
      command: {
        type: 'LongRest',
        payload: {
          action,
          characterId,
          seq: view.seq,
          ...(camp.pending ? { restId: camp.pending.restId } : {}),
        },
      },
    };
  }
  const companion = view.companions?.find((c) => c.characterId === characterId);
  if (!companion) return;
  const noun = '(?:my |the )?(?:familiar|' + companion.familiar.form + ')';
  const move = new RegExp(
    '^(?:send|move|fly|walk) ' +
      noun +
      ' (?:([0-9]+) (?:ft|feet) )?(north|south|east|west|northeast|northwest|southeast|southwest)(?: ([0-9]+) (?:ft|feet))?$',
  ).exec(line);
  const order = new RegExp('^(dismiss|recall|bring back|end) ' + noun + "('s turn| turn)?$").exec(
    line,
  );
  const send = (
    payload: Omit<CommandOf<'FamiliarOrder'>['payload'], 'seq' | 'characterId'>,
    label: string,
  ): CombatOrder => ({
    kind: 'combat',
    label,
    command: { type: 'FamiliarOrder', payload: { characterId, seq: view.seq, ...payload } },
  });
  const share = new RegExp(
    '^(?:(?:share|use) ' +
      noun +
      "(?:'s)? senses|(?:look|see) through " +
      noun +
      "(?:'s eyes)?|(?:hear|listen) through " +
      noun +
      "(?:'s ears)?)$",
  ).test(line);
  if (share)
    return companion.senses?.available
      ? send({ action: 'senses' }, 'Share familiar senses')
      : wait('Recall your familiar within 100 ft and use an available Bonus Action on your turn.');
  if (/^(?:stop sharing|release|end) (?:my |the )?(?:familiar )?senses$/.test(line))
    return companion.senses?.active
      ? send({ action: 'release-senses' }, 'Return to your own senses')
      : wait('You are not sharing senses.');
  if (move) {
    const direction = move[2] as NonNullable<CommandOf<'FamiliarOrder'>['payload']['direction']>;
    const feet = Number(move[1] ?? move[3] ?? 5);
    const first = companion.stepCosts?.find((c) => c.direction === direction)?.feet;
    if (view.attention || view.encounter?.roll)
      return wait('Wait for the table before moving your familiar.');
    if (first !== undefined && first > (companion.speed ?? 0))
      return wait(
        'The first step costs ' +
          first +
          ' ft. Your familiar has ' +
          (companion.speed ?? 0) +
          ' ft left.',
      );
    const crossing = companion.passages?.find((c) => c.direction === direction);
    if (
      !companion.entityId ||
      (!companion.steps.includes(direction) && (!crossing || feet < crossing.distance)) ||
      feet < 5 ||
      feet % 5 ||
      feet > Math.min(100, companion.speed ?? 0) ||
      (move[1] && move[3])
    )
      return wait('Choose an open direction and an available distance in 5 ft steps.');
    return send(
      { action: 'move', direction, feet },
      'Move ' +
        companion.familiar.form +
        ' ' +
        direction +
        ' ' +
        feet +
        ' ft' +
        (feet === 5 && first !== undefined
          ? ' · costs ' + first + ' ft'
          : companion.turn && crossing?.distance === feet
            ? ' · costs ' + crossing.cost + ' ft'
            : ''),
    );
  }
  if (companion.turn && ((order?.[1] === 'end' && order[2]) || /^end (my |the )?turn$/.test(line)))
    return send({ action: 'end' }, 'End familiar turn');
  if (!view.encounter && order && !order[2] && order[1] !== 'end')
    return order[1] === 'dismiss'
      ? send({ action: 'dismiss' }, 'Dismiss familiar')
      : send({ action: 'return' }, 'Recall familiar');
  // A named spirit order must never fall through to the summoner’s own action.
  const explicit = new RegExp('^(?:(?:tell|have|order|send) )?' + noun + ' (?:to )?(.+)$').exec(
    line,
  );
  const instruction = explicit?.[1] ?? line;
  const help =
    /^(?:distracts?|helps? (?:attack|against)|(?:use |uses )?help to distract) (?:the )?([\p{L}\d #·'-]+)$/u.exec(
      instruction,
    );
  if (help && (explicit || companion.turn)) {
    if (!companion.turn) return wait('Wait for your familiar’s turn.');
    if (view.encounter?.turn?.actionUsed) return wait('Your familiar already used its action.');
    const subject = help[1]!;
    const slot = /^(?:(.+?) (?:in )?)??(?:slot |#|· ?)?(\d+)$/.exec(subject);
    const word = slot ? slot[1] : subject;
    const targets = (view.encounter?.combatants ?? []).flatMap((row, i) => {
      if (!companion.helpTargets?.includes(row.creatureId) || (slot && i + 1 !== Number(slot[2])))
        return [];
      const name = view.creatures.find((c) => c.entityId === row.creatureId)?.name;
      if (!name || (word && !(' ' + name.toLowerCase()).endsWith(' ' + word))) return [];
      return [{ targetId: row.creatureId, slot: i + 1, label: name + ' · ' + (i + 1) }];
    });
    if (targets.length !== 1)
      return wait(
        targets.length
          ? 'Choose a foe by initiative number. Try “My familiar distracts slot ' +
              targets[0]!.slot +
              '.”'
          : 'Move your familiar within 5 ft of a visible foe and choose Help.',
      );
    return send(
      { action: 'help', targetId: targets[0]!.targetId },
      'Familiar · Help against ' + targets[0]!.label,
    );
  }
  if (
    companion.turn &&
    (instruction === 'dodge' || instruction === 'disengage' || instruction === 'dash')
  )
    return send({ action: instruction }, 'Familiar · ' + instruction);
  if (
    (explicit || companion.turn) &&
    /^(attacks?|casts?|shoots?|strikes?|bites?)\b/.test(instruction)
  )
    return wait('Your familiar cannot attack. Move, Help, Dash, Dodge, Disengage or end its turn.');
  return;
}

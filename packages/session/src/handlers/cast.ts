import { spiritOf } from '../familiar-link';
import { survivalEvent, recoveryHours } from '../survival';
import { tacticalRuling } from './tactical-ruling';
import { applyPending } from '../adjudication/consequences';
import type { CommandOf, CombatEffect } from '@btb/protocol';
import {
  aidBonus,
  spellGroupProblem,
  combatSpellRule,
  damageRequest,
  ENERGY_TYPES,
  SkillSchema,
  skillName,
} from '@btb/rules';
import { creatureFootprint } from '../knowledge';
import { activity, combatSpeed, save, innateSorcery } from '../combat-tools';
import { attackRollRequest, moveEvent, rollDeadline } from '../combat';
import { spellChoices, weaponPosition } from '../combat-choices';
import { spellAttack, healingModifiers, type Prepared } from '../combat-magic';
import type { CreatureRecord } from '../state';
import { accept, reject, type HandlerContext, type PendingEvent } from './types';

export function cast(
  context: HandlerContext,
  actor: CreatureRecord,
  p: CommandOf<'CombatAction'>['payload'],
  prepared: Prepared,
) {
  const { state, world, at } = context;
  const { numbers } = prepared;
  const option = spellChoices(world, state, actor, prepared.option);
  const { id, bonus, repeat, source } = option;
  const creatureId = actor.entityId,
    encounter = state.encounter!,
    turn = encounter.turn!;
  const level = p.level ?? option.level;
  const invalid = (reason: string) => reject('not-now', reason);
  if (option.unavailable) return invalid(option.unavailable);
  const spirit = p.viaFamiliar && spiritOf(state, actor);
  if (
    p.viaFamiliar &&
    (!spirit || !p.targetId || p.targets || !option.familiarTargets?.includes(p.targetId))
  )
    return invalid(
      'Your familiar needs a Reaction, must be within 100 ft of you and must be able to touch that target.',
    );
  if (turn.surged && !bonus) return invalid('Action Surge cannot grant a Magic action.');
  if (id === 'shield') return invalid('Enable Shield as a Reaction in your Spellbook.');
  if (!!repeat !== !!p.repeat) return invalid('Select the current Spiritual Weapon option.');
  if (!option.slots.includes(level)) return invalid('No available spell slot at that level.');
  const freeInitiate = option.freeInitiate && level === 1;
  if (!repeat && !freeInitiate && level && turn.slotUsed)
    return invalid('Only one spell slot per turn.');
  if (id === 'light' || id === 'mage-hand' || id === 'thaumaturgy' || id === 'minor-illusion')
    return tacticalRuling(context, actor, id, p);
  const rule = combatSpellRule(id, level, prepared.characterLevel)!;
  const base = { creatureId, round: encounter.round };
  const cost = bonus ? ('bonus' as const) : ('action' as const);
  const spend = {
    cost,
    casting: !repeat,
    ...(freeInitiate ? { initiateSource: source } : !repeat && level ? { slot: level } : {}),
    breakConcentration: !!rule.concentration && !repeat,
  };
  const label = repeat
    ? 'moves Spiritual Weapon and attacks'
    : 'casts ' +
      option.name +
      (freeInitiate ? ' (Magic Initiate · no slot)' : level ? ' (level ' + level + ')' : '');
  const events: PendingEvent[] = [];
  if (spirit)
    events.push(
      activity(state, spirit.entityId, 'delivers ' + option.name + ' by touch · Reaction', {
        cost: 'reaction',
        targetId: p.targetId!,
        effect: {
          kind: 'reaction',
          creatureId: spirit.entityId,
          targetId: spirit.entityId,
          round: encounter.round,
        },
      }),
    );
  const dc = numbers.saveDc.total + (innateSorcery(state, creatureId, source) ? 1 : 0);
  if (option.kind === 'teleport') {
    const to = option.destinations?.find(
      (c) => c.col === p.destination?.col && c.row === p.destination.row,
    );
    if (
      !to ||
      Object.values(state.creatures).some(
        (c) =>
          c.locationId === actor.locationId &&
          creatureFootprint(world, c).some((cell) => cell.col === to.col && cell.row === to.row),
      )
    )
      return invalid('Choose a visible, empty space within 30 ft.');
    const move = moveEvent(world, state, actor, [to]);
    if (move.type === 'CreatureMoved') move.payload.distanceFeet = 0;
    return accept(activity(state, creatureId, label, { ...spend, remove: ['grapple'] }), move);
  }
  const area = option.areas?.find((a) => a.direction === p.detail);
  const ids = option.areas
    ? (area?.targets ?? [])
    : (p.targets ?? (p.targetId ? [p.targetId] : []));
  const targetId = ids[0],
    target = targetId && state.creatures[targetId];
  if (!target || !targetId || (!area && ids.some((x) => !option.targets?.includes(x))))
    return reject(
      'unknown-target',
      option.areas
        ? option.kind === 'sphere'
          ? 'Choose a listed ' + option.name + ' center.'
          : 'Choose a direction containing a creature.'
        : 'Choose a visible target in range with a clear path.',
    );
  if (!spirit && option.directTargets && ids.some((id) => !option.directTargets!.includes(id)))
    return invalid('Out of reach. Choose delivery through your familiar.');
  const groupProblem = !area && spellGroupProblem(rule, ids);
  if (groupProblem) return invalid(groupProblem);
  if (id === 'spare-the-dying') {
    // The shared target list already requires a living, dying party
    // character. Only the stable recovery time needs randomness.
    events.push(activity(state, creatureId, label + ' on', { ...spend, targetId }));
    const hours = recoveryHours(state, events);
    return accept(...events, survivalEvent(target, { status: 'stable', hours }, option.name));
  }
  if (id === 'bane') {
    // Stop the caster's old concentration before rolling. A recast
    // cannot penalize the saves against its replacement.
    events.push(activity(state, creatureId, label, spend));
    const casting = applyPending(state, events);
    for (const tid of ids) {
      const check = save(world, casting, casting.creatures[tid]!, 'charisma', dc, events);
      events.push(
        activity(
          state,
          tid,
          'Charisma save ' +
            check.total +
            ' vs DC ' +
            dc +
            (check.success ? ' · resists Bane' : ' · Bane · −1d4 on attacks and saves'),
          {
            saveSource: creatureId,
            ...(!check.success
              ? {
                  effect: {
                    ...base,
                    kind: 'bane' as const,
                    targetId: tid,
                    concentration: true,
                    duration: 10,
                  },
                }
              : {}),
          },
        ),
      );
    }
    return accept(...events);
  }
  if (id === 'protection-from-poison') {
    return accept(
      ...events,
      activity(state, creatureId, label + ' on', {
        ...spend,
        targetId,
        cure: 'poisoned',
        effect: { ...base, targetId, kind: id, duration: 600 },
      }),
    );
  }
  if (id === 'lesser-restoration') {
    const conditions = option.cures?.[targetId] ?? [];
    const cure = p.detail ?? (conditions.length === 1 ? conditions[0] : undefined);
    if (
      !cure ||
      !conditions.includes(cure) ||
      (cure !== 'blinded' && cure !== 'deafened' && cure !== 'paralyzed' && cure !== 'poisoned')
    )
      return invalid('Choose one condition that the target has.');
    return accept(
      ...events,
      activity(state, creatureId, label + ' · ends ' + cure + ' on', { ...spend, targetId, cure }),
    );
  }
  if (id === 'protection-from-energy') {
    const detail = ENERGY_TYPES.find((t) => t === p.detail);
    if (!detail) return invalid('Choose Acid, Cold, Fire, Lightning or Thunder.');
    return accept(
      ...events,
      activity(state, creatureId, label + ' (' + detail + ') on', {
        ...spend,
        targetId,
        effect: { ...base, targetId, kind: id, concentration: true, duration: 600, detail },
      }),
    );
  }
  if (id === 'guidance' || id === 'protection-from-evil-and-good') {
    const skill = SkillSchema.safeParse(p.detail);
    if (id === 'guidance' && !skill.success) return invalid('Choose a skill for Guidance.');
    const guidance = id === 'guidance' && skill.success ? skill.data : undefined;
    const effect: CombatEffect = {
      ...base,
      targetId,
      kind: id,
      concentration: true,
      duration: guidance ? 10 : 100,
      ...(guidance ? { detail: guidance } : {}),
    };
    return accept(
      ...events,
      activity(
        state,
        creatureId,
        label + (guidance ? ' · ' + skillName(guidance) : ' · consumes Holy Water') + ' on',
        {
          ...spend,
          targetId,
          effect,
          ...(!guidance ? { consumeHolyWater: true } : {}),
        },
      ),
    );
  }
  if (rule.mode === 'effect') {
    events.push(activity(state, creatureId, label, spend));
    // SRD 5.2.1 p. 179. Like Bane, Hold Person ends the caster's
    // previous concentration before any target rolls a save.
    const casting =
      option.kind === 'condition' && spend.breakConcentration ? applyPending(state, events) : state;
    for (const tid of ids) {
      const current = state.creatures[tid]!;
      if (id === 'aid') {
        const aid = aidBonus(level);
        const gain = aid - (current.aid ?? 0);
        if (gain <= 0) return invalid('Aid does not stack. Choose a different target.');
        events.push(
          activity(state, creatureId, 'grants +' + gain + ' maximum and current HP to', {
            targetId: tid,
            aid,
          }),
        );
        continue;
      }
      if (id === 'longstrider') {
        const effect: CombatEffect = { ...base, targetId: tid, kind: id, duration: 600 };
        // Credit only the Speed actually gained on this turn. Preserve
        // prior movement costs and zero Speed from e.g. a grapple.
        const extra =
          tid === creatureId
            ? combatSpeed(
                world,
                {
                  ...state,
                  encounter: { ...encounter, effects: [...(encounter.effects ?? []), effect] },
                },
                actor,
              ) - combatSpeed(world, state, actor)
            : 0;
        events.push(
          activity(state, creatureId, 'casts Longstrider on', {
            targetId: tid,
            effect,
            ...(extra > 0 ? { movementFeet: turn.movementLeftFeet + extra } : {}),
          }),
        );
        continue;
      }
      if (id === 'mirror-image') {
        events.push(
          activity(state, creatureId, 'creates three duplicates with Mirror Image', {
            effect: { ...base, kind: id, targetId: creatureId, duration: 10, value: 3 },
          }),
        );
        continue;
      }
      if (id === 'mage-armor') {
        if (current.mageArmor) return invalid('Mage Armor is already active.');
        events.push(
          activity(state, creatureId, 'wards with Mage Armor', { targetId: tid, mageArmor: true }),
        );
        continue;
      }
      if (option.kind === 'condition') {
        const held = id === 'hold-person';
        const kind = held ? 'paralyzed' : p.detail;
        if (kind !== 'blinded' && kind !== 'deafened' && !(held && kind === 'paralyzed'))
          return invalid('Choose Blinded or Deafened.');
        const check = save(
          world,
          casting,
          casting.creatures[tid]!,
          held ? 'wisdom' : 'constitution',
          dc,
          events,
        );
        events.push(
          activity(
            state,
            tid,
            (held ? 'Wisdom' : 'Constitution') +
              ' save ' +
              check.total +
              ' vs DC ' +
              dc +
              (check.success ? ' · resists ' : ' · ') +
              kind,
            check.success
              ? { saveSource: creatureId }
              : {
                  saveSource: creatureId,
                  effect: {
                    ...base,
                    targetId: tid,
                    kind,
                    dc,
                    source: id,
                    duration: 10,
                    ...(held ? { concentration: true } : {}),
                  },
                },
          ),
        );
        continue;
      }
      if (id === 'command') {
        if (!p.detail || !['halt', 'grovel', 'approach', 'flee', 'drop'].includes(p.detail))
          return invalid('Choose a command.');
        const check = save(world, state, current, 'wisdom', dc, events);
        events.push(
          activity(
            state,
            creatureId,
            'commands ' +
              p.detail +
              ' · Wisdom ' +
              check.total +
              ' vs DC ' +
              dc +
              (check.success ? ' succeeds' : ' fails'),
            {
              targetId: tid,
              ...(!check.success
                ? { effect: { ...base, targetId: tid, kind: 'command', detail: p.detail } }
                : {}),
            },
          ),
        );
        continue;
      }
      if (id !== 'resistance' && id !== 'sanctuary' && id !== 'bless' && id !== 'shield-of-faith')
        return invalid('No automatic resolution for this spell.');
      if (
        id === 'resistance' &&
        (!p.detail ||
          ![
            'acid',
            'bludgeoning',
            'cold',
            'fire',
            'lightning',
            'necrotic',
            'piercing',
            'poison',
            'radiant',
            'slashing',
            'thunder',
          ].includes(p.detail))
      )
        return invalid('Choose a damage type.');
      const effect: CombatEffect = {
        ...base,
        targetId: tid,
        kind: id,
        concentration: !!rule.concentration,
        duration: id === 'shield-of-faith' ? 100 : 10,
        ...(id === 'shield-of-faith' ? {} : { dc }),
        ...(id === 'resistance' ? { detail: p.detail } : {}),
      };
      events.push(
        activity(
          state,
          creatureId,
          'grants ' + option.name + (effect.detail ? ' (' + effect.detail + ')' : '') + ' to',
          { targetId: tid, effect },
        ),
      );
    }
    return accept(...events);
  }
  let saved = false,
    description = label;
  const halfOnSave = prepared.potent || rule.halfOnSave;
  if (rule.mode === 'dexterity' || rule.mode === 'constitution') {
    const result = save(world, state, target, rule.mode, dc, events);
    saved = result.success;
    description +=
      (rule.mode === 'constitution' ? ' · Constitution save ' : ' · Dex save ') +
      result.total +
      ' vs DC ' +
      dc +
      (saved ? (halfOnSave ? ' succeeds, half damage' : ' succeeds, no damage') : ' fails');
  }
  let effect: CombatEffect | undefined;
  if (option.kind === 'weapon') {
    const pos = weaponPosition(world, state, actor, target, !!repeat);
    if (!pos) return invalid('Your Spiritual Weapon cannot reach that target.');
    const old = encounter.effects?.find(
      (e) => e.kind === 'spiritual-weapon' && e.creatureId === creatureId,
    );
    effect = {
      ...base,
      targetId: creatureId,
      kind: 'spiritual-weapon',
      source,
      value: level,
      ...pos,
      duration: 10,
      concentration: true,
      round: old?.round ?? base.round,
    };
  }
  events.push(
    activity(state, creatureId, description + (area ? ' ' + area.direction : ''), {
      ...spend,
      ...(area ? {} : { targetId }),
      effect,
    }),
  );
  if (saved && !halfOnSave) return accept(...events);
  const attack = option.healing ? undefined : spellAttack(prepared, rule);
  const request =
    rule.mode === 'attack'
      ? attackRollRequest(world, applyPending(state, events), actor, target, attack!, source)
      : damageRequest(
          rule.dice,
          option.healing
            ? healingModifiers(prepared, level)
            : attack?.damage.kind === 'dice'
              ? attack.damage.modifier
              : [],
          false,
        );
  if (option.healing) request.purpose = 'healing';
  return accept(...events, {
    type: 'CombatRollRequested',
    audience: { kind: 'party' },
    payload: {
      encounterId: encounter.encounterId,
      kind: option.healing ? 'healing' : rule.mode === 'attack' ? 'attack' : 'damage',
      creatureId,
      targetId,
      attackId: id,
      attackName: option.name,
      request,
      spell: {
        level,
        source,
        rays: rule.rays ?? 1,
        potent: prepared.potent,
        half: saved,
        ...(area || ids.length > 1 ? { targets: ids } : {}),
        ...(area?.halfCoverTargets?.length ? { halfCoverTargets: area.halfCoverTargets } : {}),
        ...(area?.threeQuartersCoverTargets?.length
          ? { threeQuartersCoverTargets: area.threeQuartersCoverTargets }
          : {}),
      },
      deadlineAt: rollDeadline(world, state, at),
    },
  });
}

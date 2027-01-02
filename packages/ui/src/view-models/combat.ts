import type {
  AttackOption,
  ExtendedChoice,
  CreatureView,
  Command,
  CommandOf,
  CombatDice,
  CombatSpell,
  EncounterOutcome,
  EncounterView,
  PendingCombatRoll,
  PlayerView,
  TranscriptItem,
} from '@btb/protocol';
import { landingLabels } from './compass';
import { rollPreviewText } from './roll-preview';
import { campOrder, extendedOrder } from './extended';
import { computed, signal, type ReadonlySignal } from '@preact/signals-core';
import { TERMS, UNITS_PER_CELL } from '@btb/core';
import {
  areaSaveAbility,
  initialSpellSaveAbility,
  ABILITY_NAMES,
  recordedWeaponSets,
  combatSpellRule,
  spellGroupProblem,
  aidBonus,
  SkillSchema,
  COMMAND_WORDS,
  ENERGY_TYPES,
  RESISTANCE_TYPES,
  skillName,
  canManeuverAgainst,
  footprintCells,
  GRID_STEP_COST_FEET,
  HALF_COVER_BONUS,
  THREE_QUARTERS_COVER_BONUS,
  coverLabel,
  type CoverBonus,
} from '@btb/rules';
import type { UiState } from './ui-state';

/**
 * The fight as the combat panel shows it (ADR 0035): Initiative order with how hurt everyone
 * looks, whose turn it is, your attacks and the buttons for your turn. The session decides every
 * outcome; this only offers choices and sends them. DOM-free, like the play model.
 */

/** A command as the model sends it: the client adds the id. */
type CommandInput = Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never;

/** A disambiguation stays bound to the attack and turn that produced it. */
export interface TargetChoice {
  readonly name: string;
  readonly slot: number;
  readonly feet: number | undefined;
  readonly problem: string | undefined;
  readonly problemLabel?: string;
  readonly cover?: string;
  readonly command: Extract<CommandInput, { type: 'CombatAttack' | 'CombatAction' }>;
}

export interface CombatOrder {
  readonly choices?: readonly TargetChoice[];
  /** An explicit weapon or attack verb can override the panel selection. */
  readonly fixedWeapon?: string;
  readonly kind: 'combat';
  readonly label: string;
  /** Missing when the player must choose a target or wait. Never send a guess. */
  readonly command?: Extract<
    CommandInput,
    {
      type:
        | 'CombatAttack'
        | 'CombatAction'
        | 'CombatDash'
        | 'EndTurn'
        | 'StartEncounter'
        | 'BeginCasting'
        | 'FinishCasting'
        | 'LongRest'
        | 'Recover'
        | 'FamiliarOrder';
    }
  >;
}

export const RELEASE_FIRST = 'Release your grapple before starting another.';
function sizeProblem(actor?: CreatureView, target?: CreatureView) {
  return actor && target && !canManeuverAgainst(actor.size, target.size)
    ? 'More than one size larger. Cannot Shove, Trip or Grapple.'
    : undefined;
}

// When either participant covers multiple squares, use the session's
// measurement. Distance alone never indicates an open path.
function separation(
  actor: CreatureView | undefined,
  target: CreatureView | undefined,
  footprintDistanceFeet?: number,
) {
  if (!actor || !target) return undefined;
  if (footprintCells(actor.size) > 1 || footprintCells(target.size) > 1)
    return footprintDistanceFeet;
  const cell = (n: number) => Math.floor(n / UNITS_PER_CELL);
  return (
    5 *
    Math.max(
      Math.abs(cell(actor.position.x) - cell(target.position.x)),
      Math.abs(cell(actor.position.z) - cell(target.position.z)),
    )
  );
}

function coverHint(value: CoverBonus, save = false) {
  return value ? ' · ' + coverLabel(value) + ' (+' + value + (save ? ' Dex save)' : ' AC)') : '';
}
export function coverText(
  choice: Pick<AttackOption, 'halfCoverTargets' | 'threeQuartersCoverTargets'> | undefined,
  id: string,
  save = false,
) {
  return coverHint(
    choice?.threeQuartersCoverTargets?.includes(id)
      ? THREE_QUARTERS_COVER_BONUS
      : choice?.halfCoverTargets?.includes(id)
        ? HALF_COVER_BONUS
        : 0,
    save,
  );
}

/** Match the initiative labels in both previews, even when several foes share a name. */
export function areaTargetName(view: PlayerView | undefined, id: string) {
  const rows = view?.encounter?.combatants;
  const index = rows?.findIndex((row) => row.creatureId === id) ?? -1;
  const row = rows?.[index];
  const target = view?.creatures.find((c) => c.entityId === id);
  if (!row || !target) return 'Creature';
  return (row.side === 'party' ? 'Ally · ' : '') + target.name + ' · ' + (index + 1);
}

/** Only the presence of each effect matters. The session rolls one d4
 * per spell even when several casters have granted the same effect. */
function effectDice(
  conditions: readonly string[] | undefined,
  roll: 'attack' | 'save',
  ending?: string,
) {
  return (
    (conditions?.includes('bless') && ending !== 'bless' ? ' · Bless (+1d4 to ' + roll + ')' : '') +
    (conditions?.includes('bane') && ending !== 'bane' ? ' · Bane (−1d4 to ' + roll + ')' : '')
  );
}

export function spellSaveHint(spell: CombatSpell | undefined) {
  if (spell?.saveDc === undefined) return '';
  const ability = initialSpellSaveAbility(spell.id);
  return ability ? ' · ' + ABILITY_NAMES[ability] + ' save DC ' + spell.saveDc : '';
}

export function areaTargetHint(
  fight: EncounterView,
  spell: CombatSpell,
  choice: NonNullable<CombatSpell['areas']>[number],
  id: string,
) {
  const save = areaSaveAbility(spell.id);
  if (!save) return '';
  const target = fight.combatants.find((c) => c.creatureId === id);
  if (save === 'constitution')
    return target?.conditions?.includes('hidden') ? '' : effectDice(target?.conditions, 'save');
  return dexSaveHint(target, 'spell', coverText(choice, id, true));
}

/** An automatic failure precedes cover and other roll modifiers in the session. */
function dexSaveHint(
  target: Pick<CombatantRow, 'conditions' | 'status'> | undefined,
  source: 'spell' | 'trip',
  cover = '',
) {
  if (!target || target.conditions?.includes('hidden')) return cover;
  if (target.conditions?.includes('paralyzed')) return ' · Paralyzed · Automatic Dex save failure';
  if (target.status === 'down') return ' · Unconscious · Automatic Dex save failure';
  return (
    cover +
    (target.conditions?.includes('restrained') ? ' · Restrained (Dex save Disadvantage)' : '') +
    (source === 'spell' ? effectDice(target.conditions, 'save') : '')
  );
}

export function shotText(
  weapon: Pick<
    AttackOption,
    'longRangeTargets' | 'halfCoverTargets' | 'threeQuartersCoverTargets' | 'enemyClose'
  >,
  id: string,
) {
  const range = weapon.longRangeTargets?.includes(id) ? ' · Long range (Disadvantage)' : '';
  const close = weapon.enemyClose ? ' · Enemy within 5 ft (Disadvantage)' : '';
  return close + range + coverText(weapon, id);
}

type AttackTarget = Pick<CombatantRow, 'creatureId' | 'feet' | 'conditions'>;

/** Without the controller's retention flag, never promise that the
 * concentration being replaced will still modify the roll. */
function endingEffect(
  fight: EncounterView,
  spell: CombatSpell | undefined,
  row: Pick<CombatantRow, 'retainedRollEffect'> | undefined,
) {
  if (!spell?.concentration || spell.repeat) return;
  const focus = fight.turn?.concentration;
  return row?.retainedRollEffect === focus ? undefined : focus;
}

function targetedSaveDice(
  fight: EncounterView,
  spell: CombatSpell,
  row: Pick<CombatantRow, 'conditions' | 'retainedRollEffect'>,
) {
  if (!initialSpellSaveAbility(spell.id) || row.conditions?.includes('hidden')) return '';
  return effectDice(row.conditions, 'save', endingEffect(fight, spell, row));
}

/** The session combines these sources with Advantage when rolling. Only
 * describe conditions on the acting player's own projected row. */
export function attackerHint(fight: EncounterView, spell?: CombatSpell, firstAttack = true) {
  const turn = fight.turn;
  if (!turn?.yours || turn.paralyzed) return '';
  const actor = fight.combatants.find((c) => c.creatureId === turn.creatureId);
  const conditions = actor?.conditions;
  if (!conditions?.length) return '';
  const penalties = ['Prone', 'Restrained', 'Blinded', 'Poisoned'].filter((label) =>
    conditions.includes(label.toLowerCase()),
  );
  const last = penalties.pop();
  const dice = effectDice(conditions, 'attack', endingEffect(fight, spell, actor));
  // Rolling spends these even on a miss. turn.aimed also stays true after
  // the roll to hold Speed at zero, so it cannot establish Advantage.
  const next = firstAttack
    ? (conditions.includes('aim') ? ' · Steady Aim (Advantage on your next attack)' : '') +
      (conditions.some((c) => c.startsWith('Sap · '))
        ? ' · Sap (Disadvantage on your next attack)'
        : '')
    : '';
  if (!last) return dice + next;
  const list = penalties.length ? penalties.join(', ') + ' and ' + last : last;
  return ' · You are ' + list + ' (Disadvantage)' + dice + next;
}

export function spellTargetHint(
  fight: EncounterView,
  spell: CombatSpell,
  level: number,
  target: AttackTarget & Pick<CombatantRow, 'status' | 'retainedRollEffect'>,
  earlierRays: readonly string[] = [],
) {
  // SRD 5.2.1 p. 159. Sacred Flame ignores cover, even when a save is rolled.
  if (spell.id === 'sacred-flame') return dexSaveHint(target, 'spell');
  // Character level affects cantrip damage dice, not which spells roll to hit.
  return combatSpellRule(spell.id, level, 1)?.mode === 'attack'
    ? attackTargetHint(spell, target, !earlierRays.includes(target.creatureId)) +
        attackerHint(fight, spell, earlierRays.length === 0)
    : shotText(spell, target.creatureId) + targetedSaveDice(fight, spell, target);
}

/** Known target conditions only. Other sources can cancel these at roll time.
 * Use the nearest occupied square just like the session attack and hit checks. */
export function attackTargetHint(
  weapon: AttackOption | CombatSpell,
  target: AttackTarget,
  firstAgainstTarget = true,
) {
  const { creatureId, feet, conditions } = target;
  let hint = shotText(weapon, creatureId);
  if (!conditions?.length || conditions.includes('hidden')) return hint;
  const close = feet !== undefined && feet <= GRID_STEP_COST_FEET;
  if (conditions.includes('prone') && feet !== undefined)
    hint += close ? ' · Prone target (Advantage)' : ' · Prone target (Disadvantage)';
  if (conditions.includes('blinded')) hint += ' · Blinded target (Advantage)';
  if (conditions.includes('restrained')) hint += ' · Restrained target (Advantage)';
  if (conditions.includes('paralyzed')) {
    hint += ' · Paralyzed target (Advantage)';
    if (close) hint += ' · Hit becomes critical';
  }
  if (firstAgainstTarget && conditions.includes('guiding bolt'))
    hint += ' · Guiding Bolt (Advantage on the next attack against this target)';
  return hint;
}

export interface CunningChoice {
  readonly tripId: string | undefined;
  readonly withdrawId: string | undefined;
  readonly poisonId: string | undefined;
}

export function sneakText(
  weapon: AttackOption,
  target: Pick<CombatantRow, 'creatureId' | 'status' | 'conditions'>,
  choice?: CunningChoice,
) {
  const sneak = weapon.sneak;
  const id = target.creatureId;
  if (
    target.status !== 'fighting' ||
    target.conditions?.includes('hidden') ||
    !sneak?.targets.includes(id)
  )
    return '';
  const trip = choice?.tripId === weapon.attackId && sneak.trip?.targets.includes(id);
  const effect = trip
    ? ' · Trip' +
      (target.conditions?.includes('prone') ? ' · Already Prone' : dexSaveHint(target, 'trip'))
    : choice?.poisonId === weapon.attackId && sneak.poisonDc
      ? ' · Poison'
      : choice?.withdrawId === weapon.attackId && sneak.withdrawFeet
        ? ' · Withdraw'
        : '';
  return ' · Sneak Attack +' + (sneak.dice - (effect ? 1 : 0)) + 'd6' + effect;
}

export function masteryName(weapon: AttackOption) {
  return weapon.toppleDc ? 'Topple' : weapon.slow ? 'Slow' : 'Graze';
}
export function masteryHint(weapon: AttackOption) {
  if (weapon.toppleDc)
    return 'Topple on a hit · DC ' + weapon.toppleDc + ' Constitution save or fall Prone.';
  if (weapon.slow)
    return 'Slow on this attack · damage reduces Speed by 10 ft until your next turn.';
  if (weapon.grazeDamage)
    return (
      'Graze on a miss · ' +
      weapon.grazeDamage +
      ' ' +
      weapon.damageType +
      ' damage before reductions.'
    );
  return undefined;
}

function unavailableTarget(problem: string, problemLabel: string) {
  return { problem, problemLabel };
}

export function weaponRestriction(
  weapon: AttackOption,
  feet: number | undefined,
  targetId: string,
) {
  if (weapon.ammunition?.left === 0)
    return unavailableTarget('No matching ammunition left. Choose a different weapon.', 'No ammo');
  const issue = weapon.targetIssues?.find((i) => i.targetId === targetId);
  if (issue?.reason === 'blocked')
    return unavailableTarget(
      'No clear path for ' + weapon.name + '. Move to a different angle.',
      'Blocked',
    );
  const limit = weapon.type === 'melee' ? (weapon.reachFeet ?? 5) : weapon.range?.long;
  if (feet !== undefined && limit !== undefined && feet > limit)
    return unavailableTarget(
      weapon.name +
        ' reaches ' +
        limit +
        ' ft. Target is ' +
        feet +
        ' ft away. Move closer or switch weapons.',
      'Out of reach',
    );
  if (issue?.reason === 'distance')
    return unavailableTarget(
      'Out of reach for ' + weapon.name + '. Move closer or switch weapons.',
      'Out of reach',
    );
  return undefined;
}

export function reachHint(weapon: AttackOption, feet: number | undefined, targetId: string) {
  return weaponRestriction(weapon, feet, targetId)?.problem;
}

type Turn = NonNullable<EncounterView['turn']>;

/** An unarmed order uses the turn's adjacency rules, independent of equipped weapons. */
export function unarmedStrike(turn: Turn): AttackOption {
  return {
    attackId: 'unarmed-strike',
    extraAttack: !!turn.extraAttacks,
    targetIssues: turn.blockedAdjacentTargets?.map((targetId) => ({
      targetId,
      reason: 'blocked' as const,
    })),
    name: 'Unarmed Strike',
    type: 'melee',
    attackBonus: 0,
    damage: '',
    damageType: 'bludgeoning',
  };
}

/** Read only the active controller's movement factors. A grapple can
 * cost nothing to drag, so the presence of a hold alone isn't enough. */
export function movementStatus(turn: Turn): string {
  if (!turn.yours) return '';
  if (turn.paralyzed) return 'Paralyzed · Speed 0';
  if (turn.aimed) return 'Steady Aim · Speed 0';
  if (turn.speedFeet === 0) return turn.canEscape ? 'Grappled · Speed 0' : 'Speed 0';
  const factor = turn.movementCostFactor ?? (turn.prone ? 2 : 1);
  if (factor <= 1) return '';
  const mode = turn.prone ? (factor > 2 ? 'Crawling and dragging' : 'Crawling') : 'Dragging';
  return mode + ' · ' + GRID_STEP_COST_FEET * factor + ' ft per ordinary square';
}

function availableDash(turn: Turn, bonus: boolean) {
  return (
    turn.yours &&
    !turn.paralyzed &&
    !turn.aimed &&
    !!turn.speedFeet &&
    (bonus ? !!turn.cunningAction && !turn.bonusUsed : !turn.actionUsed)
  );
}

/** Quote one use against a normal movement shortfall. No command or path prediction. */
export function dashOptions(turn: Turn, costFeet: number): string {
  const short = costFeet - turn.movementLeftFeet;
  if (short <= 0 || !turn.speedFeet) return '';
  const regular = availableDash(turn, false),
    bonus = availableDash(turn, true);
  if (!regular && !bonus) return '';
  const name = regular ? (bonus ? 'Dash or Bonus Dash' : 'Dash') : 'Bonus Dash';
  const missing = short - turn.speedFeet;
  return (
    ' · ' +
    name +
    ' · +' +
    turn.speedFeet +
    ' ft' +
    (missing > 0 ? ' · Still ' + missing + ' ft short' : '')
  );
}

export function dashLabel(turn: Turn | undefined, bonus = false) {
  const name = bonus ? 'Bonus Dash' : 'Dash';
  if (!turn?.speedFeet || !availableDash(turn, bonus)) return name;
  return (
    name +
    ' · +' +
    turn.speedFeet +
    ' ft · ' +
    (turn.movementLeftFeet + turn.speedFeet) +
    ' ft available'
  );
}

/** Only use the acting character's own conditions. Actual edges combine on the host. */
export function defensePreview(fight: EncounterView, action: 'dodge' | 'disengage', bonus = false) {
  const turn = fight.turn;
  if (action === 'disengage') {
    const name = bonus ? 'Bonus Disengage · Bonus Action' : 'Disengage · Action';
    return (
      name +
      ' · Your movement provokes no Opportunity Attacks this turn' +
      (turn?.movementLeftFeet === 0 ? ' · 0 ft left. This adds no movement.' : '')
    );
  }
  if (turn?.speedFeet === 0 || turn?.aimed) return 'Dodge gives no benefit at zero Speed.';
  const conditions = turn?.yours
    ? fight.combatants.find((c) => c.creatureId === turn.creatureId)?.conditions
    : undefined;
  return (
    'Dodge · Action' +
    (conditions?.includes('dodge') ? ' · Already dodging. No extra benefit.' : '') +
    (conditions?.includes('blinded')
      ? ' · Blinded. No Dodge penalty on incoming attacks.'
      : ' · Attackers you can see have Disadvantage') +
    ' · Advantage on Dexterity saves · Until your next turn while Speed is above 0'
  );
}

export function standPreview(turn: Turn | null | undefined) {
  const cost = Math.floor((turn?.speedFeet ?? 0) / 2);
  if (!turn?.speedFeet) return { cost, allowed: false, label: 'Cannot stand · Speed 0' };
  const left = turn.movementLeftFeet - cost;
  return {
    cost,
    allowed: left >= 0,
    label: 'Stand up · ' + cost + ' ft · ' + (left < 0 ? -left + ' ft short' : left + ' ft left'),
  };
}

export function concentrationText(turn: Pick<Turn, 'concentrationDetail' | 'concentration'>) {
  const detail = turn.concentrationDetail;
  if (detail?.rounds === 0) return detail.name + ' · ends this round';
  return detail
    ? detail.name +
        ' · up to ' +
        detail.rounds +
        (detail.rounds === 1 ? ' round' : ' rounds') +
        ' left'
    : turn.concentration;
}

function spentReaction(fight: EncounterView) {
  return !!fight.combatants.find((c) => c.creatureId === fight.turn?.creatureId)?.reactionSpent;
}

function sharedReaction(defense: string, alsoDodge = false) {
  const options = alsoDodge ? 'Ready, Uncanny Dodge' : 'Ready';
  return (
    ' ' +
    options +
    ' and ' +
    defense +
    ' share one Reaction. Only one can trigger before your next turn.'
  );
}

/** Enabling a preference leaves the Reaction free until the first trigger. */
export function readyWarning(fight: EncounterView) {
  const turn = fight.turn;
  if (
    turn?.shieldAuto &&
    fight.spells?.some((spell) => spell.kind === 'shield' && spell.slots.length)
  )
    return sharedReaction('automatic Shield', turn.uncannyAuto);
  return turn?.uncannyAuto ? sharedReaction('Uncanny Dodge') : '';
}

export function uncannyHint(fight: EncounterView) {
  return (
    'While enabled this fight, spend your Reaction to halve damage from the first hit by an attacker you can see.' +
    (spentReaction(fight)
      ? ' Reaction spent until your next turn.'
      : fight.turn?.ready
        ? sharedReaction('Uncanny Dodge')
        : '')
  );
}

/** The toggle sets a preference. The session checks the Reaction and
 * selects the lowest remaining slot again when an attack would hit. */
export function shieldHint(fight: EncounterView, spell: CombatSpell) {
  const level = spell.slots[0];
  if (!level) return 'No slots left.';
  const turn = fight.turn;
  const spent = spentReaction(fight);
  return (
    spell.summary +
    ' this encounter. Lowest slot now · Level ' +
    level +
    '.' +
    (spent
      ? ' Reaction spent until your next turn.'
      : turn?.ready
        ? sharedReaction('automatic Shield')
        : '') +
    (turn?.slotUsed ? ' A spell slot was already spent this turn.' : '')
  );
}

/** Reusing a Spiritual Weapon continues the original concentration. */
export function replacementHint(turn: Turn, spell: CombatSpell | undefined) {
  return spell?.concentration && !spell.repeat && turn.concentration
    ? ' · Replaces ' + concentrationText(turn)
    : '';
}

function blastAllies(fight: EncounterView, targets: readonly string[]) {
  return targets.filter((id) =>
    fight.combatants.some((c) => c.side === 'party' && c.creatureId === id),
  );
}

/** Preview only. Preserve listed order on ties and require every target
 * to be a known foe. Do not infer anything from other map squares. */
export function foesOnlyArea(spell: CombatSpell, fight: EncounterView) {
  if (!spell.areas?.length) return;
  const foes = new Set(
    fight.combatants
      .filter((c) => c.side === 'foes' && c.status !== 'fled')
      .map((c) => c.creatureId),
  );
  let best: (typeof spell.areas)[number] | undefined;
  for (const area of spell.areas) {
    if (
      area.targets.length > (best?.targets.length ?? 0) &&
      area.targets.every((id) => foes.has(id))
    )
      best = area;
  }
  return best;
}

function spellEffect(detail?: string) {
  return detail ? ' · ' + detail.charAt(0).toUpperCase() + detail.slice(1) : '';
}

/** Resolve the selected IDs again on each view. A slot can change or vanish
 * while the Spellbook stays open. Preserve repeated ray and dart assignments. */
export function groupCastPreview(
  view: PlayerView,
  spell: CombatSpell,
  level: number,
  ids: readonly string[],
  detail?: string,
) {
  const fight = view.encounter;
  if (!fight) return { label: 'Target unavailable', available: false };
  const rule = combatSpellRule(spell.id, level, 1);
  const kind = rule?.rays ? 'Ray' : rule?.extra ? 'Dart' : undefined;
  const side = spellSide(spell);
  const actor = view.creatures.find((c) => c.entityId === fight.turn?.creatureId);
  let available = true;
  const targets = ids
    .map((id, i) => {
      const prefix = kind ? kind + ' ' + (i + 1) + ' → ' : '';
      const index = fight.combatants.findIndex((c) => c.creatureId === id);
      const row = fight.combatants[index];
      const target = view.creatures.find((c) => c.entityId === id);
      const feet = separation(actor, target, row?.footprintDistanceFeet);
      if (
        !target ||
        row?.side !== side ||
        row.status === 'fled' ||
        (side === 'foes' && row.status !== 'fighting') ||
        (spell.targets
          ? !spell.targets.includes(id)
          : feet !== undefined && feet > spell.rangeFeet) ||
        (spell.directTargets && !spell.directTargets.includes(id))
      ) {
        available = false;
        return prefix + 'Target unavailable';
      }
      const name = (side === 'party' ? 'Ally · ' : '') + target.name + ' · ' + (index + 1);
      const aid = aidHint(view, spell, id, level);
      if (aid?.problem) available = false;
      const hint =
        kind === 'Ray'
          ? attackTargetHint(
              spell,
              { creatureId: id, conditions: row.conditions, feet },
              ids.indexOf(id) === i,
            )
          : (aid?.label ?? healingHint(view, spell, id) ?? targetedSaveDice(fight, spell, row));
      return prefix + name + hint;
    })
    .join(', ');
  // Show the caster's conditions once, then list each ray's target effects.
  const attacker = kind === 'Ray' ? attackerHint(fight, spell) : '';
  return {
    label:
      spell.name +
      spellEffect(detail) +
      ' · Level ' +
      level +
      attacker +
      ' · ' +
      targets +
      spellSaveHint(spell),
    available,
  };
}

/** Healing can replace lost HP only. Initiative already includes active
 * changes to maximum HP and keeps temporary HP in a separate balance. */
export function healingHint(view: PlayerView | undefined, spell: CombatSpell, id: string) {
  if (!spell.healing || !['cure-wounds', 'healing-word', 'mass-healing-word'].includes(spell.id))
    return;
  const hp = view?.encounter?.combatants.find(
    (c) => c.creatureId === id && c.side === 'party',
  )?.hitPoints;
  if (!hp) return;
  const missing = hp.maximum - hp.current;
  return missing > 0
    ? ' · ' + (hp.current === 0 ? '0 HP · ' : '') + 'Missing ' + missing + ' HP'
    : ' · Full HP · No healing';
}

export function aidHint(
  view: PlayerView | undefined,
  spell: CombatSpell | undefined,
  id: string,
  level: number,
) {
  if (spell?.id !== 'aid') return;
  const current = view?.creatures.find((c) => c.entityId === id)?.hitPointBonus ?? 0;
  const gain = aidBonus(level) - current;
  return gain > 0
    ? { label: ' · +' + gain + ' current and maximum HP', problem: undefined }
    : {
        label: ' · Aid already +' + current + ' HP',
        problem: 'Equal or stronger Aid already active. Choose a higher slot or another target.',
      };
}

export function usesMagicInitiate(spell: CombatSpell, level: number) {
  return !!spell.freeInitiate && level === 1;
}

/** Keep material and slot costs separate. A free cast can still consume a flask. */
function castCostHint(spell: CombatSpell | undefined, level: number) {
  if (!spell) return '';
  if (spell.repeat) return ' · ' + spell.summary;
  const ward = spell.id === 'protection-from-evil-and-good';
  const slot = usesMagicInitiate(spell, level)
    ? ' · Magic Initiate · no slot'
    : ward
      ? ' · Uses a spell slot'
      : '';
  return slot + (ward ? ' · Consumes Holy Water' : '');
}

export function spellProblem(spell: CombatSpell, turn: Turn, level: number) {
  if (spell.unavailable) return spell.unavailable;
  if (spell.kind === 'shield') return;
  if (turn.surged && !spell.bonus) return 'Action Surge cannot grant a Magic action.';
  if (spell.bonus ? turn.bonusUsed : turn.actionUsed)
    return spell.bonus ? 'Bonus Action spent.' : 'Action spent.';
  if (spell.level && !spell.repeat && !usesMagicInitiate(spell, level) && turn.slotUsed)
    return 'One spell slot per turn. You can still use a cantrip if you have an action.';
  if (!spell.slots.includes(level))
    return spell.slots.length && spell.level
      ? 'No slot at that level. Choose an available level in the Spellbook.'
      : 'No slot available at that level.';
  return undefined;
}

export function castCommand(
  turn: Turn,
  spell: CombatSpell,
  level: number,
  targetId?: string,
  extra: Pick<ActionPayload, 'targets' | 'detail' | 'destination' | 'viaFamiliar'> = {},
) {
  return {
    type: 'CombatAction' as const,
    payload: {
      characterId: turn.creatureId,
      turnId: turn.turnId,
      action: 'cast' as const,
      spellId: spell.id,
      source: spell.source,
      level,
      ...(targetId ? { targetId } : {}),
      ...(spell.repeat ? { repeat: true } : {}),
      ...(targetId &&
      spell.familiarTargets?.includes(targetId) &&
      !spell.directTargets?.includes(targetId)
        ? { viaFamiliar: true }
        : {}),
      ...extra,
    },
  };
}

type ActionPayload = Extract<CommandInput, { type: 'CombatAction' }>['payload'];
const simpleActions: Record<string, ActionPayload['action']> = {
  'steady aim': 'aim',
  'use steady aim': 'aim',
  'take steady aim': 'aim',
  'drop prone': 'drop-prone',
  'go prone': 'drop-prone',
  'stand up': 'stand',
  'release grapple': 'release',
  'release the grapple': 'release',
  'drop concentration': 'drop-concentration',
  'end concentration': 'drop-concentration',
  'cancel ready': 'cancel-ready',
};
export function spellSide(spell?: CombatSpell) {
  return spell?.healing || spell?.kind === 'party' || spell?.kind === 'resistance'
    ? 'party'
    : 'foes';
}

/** Temporary HP do not fill a wound. A Fighter at full HP may
 * still use Second Wind to move if the session offers Tactical Shift. */
export function secondWindPreview(fight: EncounterView, turn: Turn) {
  const hp = fight.combatants.find((c) => c.creatureId === turn.creatureId)?.hitPoints;
  const missing = hp && Math.max(0, hp.maximum - hp.current);
  const full = missing === 0;
  const label =
    'Second Wind · ' +
    (turn.secondWind ?? 0) +
    ' left · Bonus Action' +
    (full
      ? ' · Full HP · No healing'
      : ' · 1d10 + Fighter level' + (missing ? ' · Missing ' + missing + ' HP' : ''));
  return { label, full };
}

/** The session has already accounted for reach, visibility and
 * competing sources of Advantage and Disadvantage in afterAim. */
export function steadyAimPreview(view: PlayerView | undefined, weapon: AttackOption | undefined) {
  const cost = 'Bonus Action · Speed 0 · Advantage on the next attack this turn unless canceled';
  const fight = view?.encounter;
  if (fight?.turn?.actionUsed) return cost + ' · Regular action spent';
  if (!fight || !weapon) return cost;
  const targets =
    weapon.ammunition?.left === 0
      ? []
      : fight.combatants.flatMap((row) =>
          row.side === 'foes' &&
          row.status === 'fighting' &&
          !row.conditions?.includes('hidden') &&
          weapon.afterAim?.includes(row.creatureId) &&
          view?.creatures.some((c) => c.entityId === row.creatureId)
            ? [areaTargetName(view, row.creatureId)]
            : [],
        );
  return (
    cost +
    ' · ' +
    weapon.name +
    (targets.length ? ' · Sneak Attack against ' + targets.join(', ') : '')
  );
}

export function surgePreview(turn: Turn) {
  return 'Action Surge · ' + (turn.actionSurge ?? 0) + ' left · One extra action except Magic';
}

export function readyProblem(weapon: AttackOption | undefined, reactionSpent: boolean) {
  if (reactionSpent) return 'Your Reaction is spent. Ready is unavailable until your next turn.';
  if (weapon?.ammunition?.left === 0)
    return 'No matching ammunition left. Choose a different weapon.';
  return;
}

/** Exact Strength choices shared by the controls and typed declarations. */
export function primalCheckOrder(turn: Turn, action: 'hide' | 'escape') {
  const hide = action === 'hide';
  return {
    name: hide ? 'Hide · Strength (Stealth)' : 'Escape · Strength (Acrobatics)',
    preview: hide
      ? { check: turn.hideChecks?.primalStealth, hide: 'primal' as const }
      : { check: turn.escapeChecks?.primalAcrobatics },
    command: {
      type: 'CombatAction' as const,
      payload: {
        characterId: turn.creatureId,
        turnId: turn.turnId,
        action,
        primalKnowledge: true as const,
        ...(hide ? {} : { detail: 'acrobatics' }),
      },
    },
  };
}

function specialOrder(
  line: string,
  view: PlayerView,
  fight: EncounterView,
  selected?: string,
): CombatOrder | undefined {
  if (
    /[?"“”]|\b(if|when|unless|then|after|before|or|not|without|until|instead|might|would|could)\b/.test(
      line,
    )
  )
    return;
  const turn = fight.turn;
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const waitForTurn = () =>
    wait(fight.roll ? 'Finish the pending roll first.' : 'Wait for your turn.');
  const send = (
    action: ActionPayload['action'],
    extra: Partial<ActionPayload> = {},
  ): CombatOrder =>
    !turn?.yours || fight.roll
      ? waitForTurn()
      : {
          kind: 'combat',
          label: line,
          command: {
            type: 'CombatAction',
            payload: { characterId: turn.creatureId, turnId: turn.turnId, action, ...extra },
          },
        };
  const withdraw = /^(?:use )?(?:cunning strike )?withdraw to (-?\d{1,6})\s*,\s*(-?\d{1,6})$/.exec(
    line,
  );
  if (withdraw)
    return turn?.withdraw
      ? send('withdraw', {
          destination: { col: Number(withdraw[1]), row: Number(withdraw[2]) },
          withdrawId: turn.withdraw.id,
        })
      : wait('Choose Withdraw on your Sneak Attack before moving.');
  const athlete = /^(?:use )?remarkable athlete to (-?\d{1,6})\s*,\s*(-?\d{1,6})$/.exec(line);
  if (athlete)
    return turn?.criticalMove
      ? send('remarkable-athlete', {
          destination: { col: Number(athlete[1]), row: Number(athlete[2]) },
          criticalMoveId: turn.criticalMove.id,
        })
      : wait('Remarkable Athlete needs a new critical hit on your turn.');
  const shift = /^(?:use )?(?:second wind|tactical shift) to (-?\d{1,6})\s*,\s*(-?\d{1,6})$/.exec(
    line,
  );
  const surge = /^(?:use )?action surge$/.test(line);
  if (shift || surge || /^(?:use )?second wind$/.test(line)) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    if (view.attention) return wait('Finish the pending ruling first.');
    if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
    if (surge) {
      if (turn.surged) return wait('Action Surge already used this turn.');
      if (!turn.actionSurge) return wait('No Action Surge available.');
      if (!turn.actionUsed) return wait('Spend your action before Action Surge.');
      return { ...send('action-surge'), label: surgePreview(turn) };
    }
    if (turn.bonusUsed) return wait('Bonus Action spent.');
    if (!turn.secondWind) return wait('No Second Wind available.');
    const { label, full } = secondWindPreview(fight, turn);
    if (shift) {
      if (!turn.tacticalShiftFeet) return wait('Tactical Shift is unavailable.');
      const destination = { col: Number(shift[1]), row: Number(shift[2]) };
      return {
        ...send('second-wind', { destination }),
        label:
          label +
          ' · Tactical Shift up to ' +
          turn.tacticalShiftFeet +
          ' ft → ' +
          destination.col +
          ', ' +
          destination.row,
      };
    }
    if (full)
      return wait(label + (turn.tacticalShiftFeet ? ' · Choose Tactical Shift to move.' : ''));
    return { ...send('second-wind'), label };
  }
  const escape =
    /^(?:escape|break free (?:from|of)) (?:the )?grapple(?: (?:with|using) (athletics|acrobatics|primal knowledge))?$/.exec(
      line,
    );
  const hide = /^(?:bonus (?:action )?)?hide(?: (?:with|using) primal knowledge)?$/.test(line);
  if (escape || hide) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
    if (view.attention) return wait('Finish the pending ruling first.');
    const bonus = hide && line.startsWith('bonus');
    const primal = line.endsWith(' primal knowledge');
    if (primal && bonus)
      return wait('This Primal Knowledge shortcut uses an action. Leave out “Bonus” to choose it.');
    if (bonus && !turn.cunningAction) return wait('Bonus Hide requires Cunning Action.');
    if (bonus ? turn.bonusUsed : turn.actionUsed)
      return wait(bonus ? 'Bonus Action spent.' : 'Action spent.');
    if (escape && !turn.canEscape) return wait('No grapple to escape.');
    if (primal) {
      if (!turn.primalKnowledge)
        return wait('Primal Knowledge requires the feature and an active Rage.');
      const choice = primalCheckOrder(turn, escape ? 'escape' : 'hide');
      if (!choice.preview.check) return wait('Primal Knowledge check unavailable.');
      return {
        kind: 'combat',
        label: choice.name + rollPreviewText(choice.preview),
        command: choice.command,
      };
    }
    if (escape) {
      const skill = escape[1];
      if (skill !== 'athletics' && skill !== 'acrobatics')
        return wait('Choose Athletics or Acrobatics to escape.');
      return {
        ...send('escape', { detail: skill }),
        label: 'Escape · ' + skill + rollPreviewText({ check: turn.escapeChecks?.[skill] }),
      };
    }
    return {
      ...send('hide', { bonus }),
      label:
        (bonus ? 'Bonus Hide' : 'Hide behind cover') +
        rollPreviewText({ check: turn.hideChecks?.stealth, hide: 'ordinary' }),
    };
  }
  const tactic = /^(?:use (?:the )?)?(search|study|utilize|influence)(?: action)?(?: (.+))?$/.exec(
    /^(?:listen for|look for|watch for) [^?]+$/.test(line) ? 'search ' + line : line,
  );
  const utility =
    /^(?:cast|use) (?:my )?(mage hand|minor illusion|thaumaturgy|light)(?: (.+))?$/.exec(line);
  if (tactic || utility) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    if (turn.actionUsed) return wait('Action spent.');
    const detail = (tactic ?? utility)![2];
    if (!detail || detail.length > 120 || /\b(?:and|also)\b/.test(detail))
      return wait('Describe one action in up to 120 characters.');
    if (utility) {
      const spells =
        fight.spells?.filter((s) => s.kind === 'ruling' && s.name.toLowerCase() === utility[1]) ??
        [];
      const spell = spells[0];
      if (!spell || spells.length !== 1)
        return wait('Choose a prepared cantrip in your Spellbook.');
      const problem = spellProblem(spell, turn, 0);
      return problem
        ? wait(problem)
        : send('cast', { spellId: spell.id, source: spell.source, level: 0, detail });
    }
    if (tactic?.[1] === 'influence') {
      const match = /^(?:the )?(?:slot |#)?(\d+|[\p{L}' -]+?) (?:to|by|with) (.+)$/u.exec(detail);
      const targets = fight.combatants.filter((c, i) => {
        const name = view.creatures.find((v) => v.entityId === c.creatureId)?.name.toLowerCase();
        return (
          c.status === 'fighting' &&
          c.side === 'foes' &&
          (String(i + 1) === match?.[1] ||
            (name && match && (name === match[1] || name.endsWith(' ' + match[1]))))
        );
      });
      if (!match || targets.length !== 1)
        return wait('Name one target and request. Try “I influence slot 2 to surrender”.');
      return send('influence', { targetId: targets[0]!.creatureId, detail: match[3]! });
    }
    if (tactic?.[1] === 'utilize') {
      const match = /^(?:the )?(.+?) to (.+)$/.exec(detail);
      const objects = view.objects.filter((o) => o.name.toLowerCase() === match?.[1]);
      if (!match || objects.length !== 1)
        return wait(
          'Name one visible object and what to do. Try “I utilize the lever to open the door”.',
        );
      return send('utilize', { targetId: objects[0]!.id, detail: match[2]! });
    }
    return send(tactic?.[1] === 'search' ? 'search' : 'study', { detail });
  }
  if (turn?.innateSorcery && !turn.bonusUsed && /^(?:(?:activate|use) )?innate sorcery$/.test(line))
    return send('innate-sorcery');
  if (turn?.rage?.action === 'rage' && (line === 'rage' || line === 'enter rage'))
    return send('rage');
  if (turn?.rage?.action === 'extend-rage' && line === 'extend rage') return send('extend-rage');
  if (turn?.yours && !fight.roll && Object.hasOwn(simpleActions, line)) {
    const action = simpleActions[line];
    if (action === 'aim') {
      if (view.attention) return wait('Finish the pending ruling first.');
      if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
      if (turn.bonusUsed) return wait('Bonus Action spent.');
      if (!turn.canAim)
        return wait('Steady Aim unavailable. Requires the feature and no movement this turn.');
      const weapon = fight.attacks.find((a) => a.attackId === selected);
      return { ...send(action), label: 'Steady Aim · ' + steadyAimPreview(view, weapon) };
    }
    if (action === 'drop-concentration' || action === 'release') {
      if (view.attention) return wait('Finish the pending ruling first.');
      if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
      if (action === 'drop-concentration') {
        if (!turn.concentration) return wait('You are not concentrating.');
        return {
          ...send(action),
          label: 'End Concentration · ' + concentrationText(turn) + ' · No action cost',
        };
      }
      if (!turn.grappling)
        return wait(
          turn.canEscape
            ? 'You are held. Escaping a grapple takes an action.'
            : 'You are not grappling a creature.',
        );
      return {
        ...send(action),
        label:
          'Release your grapple · No action cost' + (turn.canEscape ? ' · You are still held' : ''),
      };
    }
    if (action === 'cancel-ready') {
      if (view.attention) return wait('Finish the pending ruling first.');
      if (!turn.ready) return wait('No attack is readied.');
      return { ...send(action), label: 'Cancel Ready · No action refunded.' };
    }
    if (action === 'drop-prone') {
      if (turn.prone) return wait('You are already Prone.');
      if (turn.speedFeet === 0) return wait('You cannot drop Prone with Speed 0.');
    }
    if (action === 'stand') {
      if (view.attention) return wait('Finish the pending ruling first.');
      if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
      if (!turn.prone) return wait('You are already standing.');
      const preview = standPreview(turn);
      return preview.allowed ? { ...send(action), label: preview.label } : wait(preview.label);
    }
  }
  if (Object.hasOwn(simpleActions, line)) return send(simpleActions[line]!);
  if (/^(enable|disable) uncanny dodge$/.test(line)) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    if (view.attention) return wait('Finish the pending ruling first.');
    if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
    if (turn.uncannyAuto === undefined) return wait('Uncanny Dodge unavailable.');
    const enabling = line.startsWith('enable');
    if (turn.uncannyAuto === enabling)
      return wait(enabling ? 'Uncanny Dodge is already enabled.' : 'Uncanny Dodge is off.');
    return {
      ...send('uncanny-auto'),
      label: enabling ? 'Enable Uncanny Dodge · ' + uncannyHint(fight) : 'Disable Uncanny Dodge',
    };
  }
  if (/^(?:use |cast |enable |disable )shield$/.test(line)) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    const shield = fight.spells?.find((s) => s.kind === 'shield');
    if (!shield) return wait('Shield is not prepared.');
    const enabling = !line.startsWith('disable');
    if (!!turn.shieldAuto === enabling)
      return wait(enabling ? 'Automatic Shield is already enabled.' : 'Automatic Shield is off.');
    if (enabling && !shield.slots.length) return wait(shieldHint(fight, shield));
    return {
      ...send('shield-auto'),
      label: enabling
        ? 'Enable automatic Shield · ' + shieldHint(fight, shield)
        : 'Disable automatic Shield',
    };
  }
  const counter = / (?:in response to an attack|against an attack|to counterattack)$/.test(line);
  const ready = /^ready (?:an? )?(?:attack(?: with )?)?(?:my )?([\p{L} -]+)?$/u.exec(
    line.replace(/ (?:in response to an attack|against an attack|to counterattack)$/, ''),
  );
  if (ready) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    if (view.attention) return wait('Finish the pending ruling first.');
    if (turn.actionUsed) return wait('Action spent.');
    const weapon = fight.attacks.find((a) =>
      ready[1] ? a.name.toLowerCase() === ready[1] : a.attackId === selected,
    );
    const problem = readyProblem(weapon, spentReaction(fight));
    const warning = readyWarning(fight);
    if (problem) return wait(problem);
    if (!weapon) return wait('Choose a weapon to ready.');
    return {
      ...send(counter ? 'ready-counter' : 'ready', { detail: weapon.attackId }),
      label:
        'Ready · ' +
        weapon.name +
        (counter ? ' · after a foe attacks you' : ' · when a foe enters visible reach') +
        ' · Action now · Reaction when triggered' +
        (warning ? '.' + warning : ''),
    };
  }
  const sphere =
    /^(?:cast|use) (fireball|shatter) (?:at |on )?(?:square )?(-?\d+)(?:, ?| )(-?\d+)(?: at level (\d))?$/.exec(
      line,
    );
  const area =
    /^(?:cast|use) (thunderwave|burning hands|lightning bolt)(?: (?:to the |toward the |facing )?((?:north|south)(?:[ -]?(?:east|west))?|east|west))(?: at level (\d))?$/.exec(
      line,
    );
  const teleport =
    /^(?:cast|use) misty step (?:to )?(?:square )?(-?\d+)(?:, ?| )(-?\d+)(?: at level (\d))?$/.exec(
      line,
    );
  if (area || teleport || sphere) {
    if (!turn?.yours || fight.roll) return waitForTurn();
    const spell = fight.spells?.find((s) =>
      sphere
        ? s.id === sphere[1]
        : area
          ? s.id === area[1]!.replace(' ', '-')
          : s.kind === 'teleport',
    );
    if (!spell) return wait('Check your prepared spells.');
    const slot = area?.[3] ?? teleport?.[3] ?? sphere?.[4];
    const level = slot ? Number(slot) : spell.level;
    const problem = spellProblem(spell, turn, level);
    if (problem) return wait(problem);
    if (area || sphere) {
      const direction = sphere
        ? 'at ' + Number(sphere[2]) + ', ' + Number(sphere[3])
        : area![2]!.replace(/[ -]/, '');
      const choice = spell.areas?.find((a) => a.direction === direction);
      if (!choice?.targets.length)
        return wait(
          sphere
            ? 'Choose a listed ' + spell.name + ' center.'
            : 'No visible target in that direction.',
        );
      const name = (id: string) => areaTargetName(view, id);
      const names = choice.targets.map((id) => name(id) + areaTargetHint(fight, spell, choice, id));
      const allies = blastAllies(fight, choice.targets);
      const warning = allies.length
        ? ' · Allies in blast · ' +
          allies.map((id) => name(id) + (id === turn.creatureId ? ' (caster)' : '')).join(', ')
        : '';
      return {
        ...send('cast', { spellId: spell.id, source: spell.source, level, detail: direction }),
        label:
          spell.name +
          ' ' +
          direction +
          ' · Level ' +
          level +
          ' → ' +
          names.join(', ') +
          spellSaveHint(spell) +
          warning,
      };
    }
    const destination = spell.destinations?.find(
      (d) => d.col === Number(teleport![1]) && d.row === Number(teleport![2]),
    );
    if (!destination) return wait('Choose an available Misty Step square in your Spellbook.');
    const order = send('cast', {
      spellId: spell.id,
      source: spell.source,
      level,
      destination: { col: destination.col, row: destination.row },
    });
    if (!order.command || !turn) return order;
    return {
      ...order,
      label:
        spell.name +
        ' landing · ' +
        landingLabels(view, turn.creatureId)(destination) +
        ' · Level ' +
        level,
    };
  }
  const group =
    /^cast (bless|bane|aid|longstrider|mass healing word|hold person|blindness|deafness|command (?:halt|grovel|approach|flee|drop)|magic missile|scorching ray) (?:on|at) (.+ and .+?)(?: at level (\d))?$/.exec(
      line,
    );
  if (group && turn?.yours && !fight.roll) {
    const orders = group[2]!
      .split(/, (?:and )?| and /)
      .map((noun) =>
        actionOrder(
          'cast ' + group[1] + ' on ' + noun + (group[3] ? ' at level ' + group[3] : ''),
          view,
          fight,
        ),
      );
    const unavailable = orders.find((o) => o && !o.command && !o.choices);
    if (unavailable) return unavailable;
    const first = orders[0]?.command;
    const ids = orders.flatMap((o) =>
      o?.command?.type === 'CombatAction' && o.command.payload.targetId
        ? [o.command.payload.targetId]
        : [],
    );
    if (first?.type !== 'CombatAction' || ids.length !== orders.length)
      return wait('Name each target by initiative slot or choose them in the Spellbook.');
    if (orders.some((o) => o?.command?.type === 'CombatAction' && o.command.payload.viaFamiliar))
      return wait(
        'A familiar can touch one target. Choose one ally or touch the whole group directly.',
      );
    const { spellId, level } = first.payload;
    if (
      !spellId ||
      level === undefined ||
      orders.some(
        (o) =>
          o?.command?.type !== 'CombatAction' ||
          o.command.payload.level !== level ||
          o.command.payload.spellId !== spellId,
      )
    )
      return wait('Choose one spell and slot level for the whole group.');
    const rule = combatSpellRule(spellId, level, 1);
    if (!rule) return wait('Choose targets in the Spellbook.');
    const groupProblem = spellGroupProblem(rule, ids);
    if (groupProblem) return wait(groupProblem);
    const spell = fight.spells?.find((s) => s.id === spellId && s.source === first.payload.source);
    if (!spell) return wait('Check your prepared spells.');
    const preview = groupCastPreview(view, spell, level, ids, first.payload.detail);
    if (!preview.available) return wait(preview.label);
    return {
      ...send('cast', { ...first.payload, targets: ids }),
      label: preview.label + replacementHint(turn, spell),
    };
  }
  return undefined;
}

function actionOrder(
  line: string,
  view: PlayerView,
  fight: EncounterView,
): CombatOrder | undefined {
  // Direct orders only. Questions and conditional plans stay with Aldric.
  if (
    /[?"“”]|\b(if|when|unless|then|after|before|and|or|not|without|until|instead|might|would|could)\b/.test(
      line.replace(/^((?:cast|casting|use) (?:my )?protection from evil) and good\b/, '$1 good'),
    )
  )
    return;
  const via =
    /^(?:cast|casting|use) .+? (?:through|via|using) (?:my |the )?(?:familiar )?([a-z]+)(?: familiar)?$/.exec(
      line,
    );
  if (via)
    line = line.replace(
      / (?:through|via|using) (?:my |the )?(?:familiar )?[a-z]+(?: familiar)?$/,
      '',
    );
  const guidance =
    /^(?:cast|casting|use) (?:my )?guidance(?: (?:for |with )?([a-z ]+?))? (?:on|at) (.+?)(?: (?:for|with) ([a-z ]+))?$/.exec(
      line,
    );
  const skill =
    guidance &&
    SkillSchema.options.find((s) => skillName(s).toLowerCase() === (guidance[1] ?? guidance[3]));
  if (guidance && skill && !(guidance[1] && guidance[3])) line = 'cast guidance on ' + guidance[2];
  line = line.replace(
    /^(?:cast|casting|use) lesser restoration (?:on|at) (.+?) (?:for|to end|to cure) (blinded|deafened|paralyzed|poisoned)( at level [2-9])?$/,
    'cast lesser restoration $2 on $1$3',
  );
  const cure =
    /^(?:cast|casting|use) lesser restoration (?:to end )?(blinded|deafened|paralyzed|poisoned) (?:on|at) /.exec(
      line,
    )?.[1];
  if (cure) line = line.replace(' ' + cure + ' ', ' ').replace(' to end on ', ' on ');
  const sense = /^cast(?:ing)? (blindness|deafness) (?:on|at|against|targeting) /.exec(line)?.[1];
  if (sense) line = line.replace(sense, 'blindness deafness');
  const detail =
    (sense === 'blindness' ? 'blinded' : sense ? 'deafened' : undefined) ||
    skill ||
    cure ||
    /^(?:cast|use) (?:command|resistance|protection from energy) ([a-z]+) (?:on|at) /.exec(
      line,
    )?.[1];
  if (detail && !cure && !skill && !sense) line = line.replace(' ' + detail + ' ', ' ');
  const cast =
    // A final “at level 3” is a slot choice even when no target is written.
    /^(?:cast|casting|use) (?:my )?([\p{L} '-]+?)(?: (?:at(?! level \d(?: slot)?$)|on|against|targeting|toward|towards) (?:the )?(?:(nearest|closest|closer) )?([\p{L}\d #·'-]+?))?(?: (?:at |using (?:a )?)?level (\d)(?: slot)?)?$/u.exec(
      line,
    );
  const tactic =
    /^(?:(?:take|use) (?:the |my )?)?(?:(bonus) (?:action (?:to )?)?)?(dodge|disengage|dash)(?: action)?$/.exec(
      line,
    );
  const strike = /^(shove|trip|grapple) (?:the )?(?:(nearest|closest) )?([\p{L}\d #·'-]+)$/u.exec(
    line,
  );
  const help = strike
    ? ['', strike[2], strike[3]]
    : /^(?:help (?:attack|against)|distract|(?:use |take )(?:the )?help(?: action)?(?: to distract)?) (?:the )?(?:(nearest|closest) )?([\p{L}\d #·'-]+)$/u.exec(
        line,
      );
  if (via && tactic) return;
  const name = cast?.[1]?.trim().replace(/[- ]/g, '');
  const spells =
    fight.spells?.filter((s) => s.name.toLowerCase().replace(/[- /]/g, '') === name) ?? [];
  const spell = spells[0];
  if (!tactic && !help && !spell && !/^cast(?:ing)? /.test(line)) return;
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const turn = fight.turn;
  if (fight.roll) return wait('Finish the pending roll first.');
  if (!turn?.yours) return wait('Wait for your turn.');
  const payload = { characterId: turn.creatureId, turnId: turn.turnId };
  if (tactic) {
    const action = tactic[2] as 'dash' | 'disengage' | 'dodge';
    const bonus = !!tactic[1];
    if (view.attention) return wait('Finish the pending ruling first.');
    if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
    if (bonus && action === 'dodge')
      return wait('Dodge takes an action. Cunning Action cannot make it a Bonus Action.');
    if (action === 'dodge' && (turn.speedFeet === 0 || turn.aimed))
      return wait(defensePreview(fight, action));
    if (action === 'dash' && (turn.speedFeet === 0 || turn.aimed))
      return wait('Speed is zero. Dash cannot add movement.');
    if (bonus && !turn.cunningAction)
      return wait('Cunning Action is required for a bonus Dash or Disengage.');
    if (bonus ? turn.bonusUsed : turn.actionUsed)
      return wait(bonus ? 'Bonus Action spent.' : 'Action spent.');
    if (action === 'disengage' && turn.disengaged) return wait('Already disengaged.');
    if (action === 'dash' && !bonus)
      return { kind: 'combat', label: dashLabel(turn), command: { type: 'CombatDash', payload } };
    return {
      kind: 'combat',
      label: action === 'dash' ? dashLabel(turn, true) : defensePreview(fight, action, bonus),
      command: { type: 'CombatAction', payload: { ...payload, action, bonus } },
    };
  }
  if (help && !strike && turn.hasAttackAlly === false)
    return wait('Help needs an ally who can attack.');
  if (!spell && !help)
    return wait('That spell is not available here. Check the Spellbook for combat spells.');
  if (spells.length > 1) return wait('Choose the casting source in your Spellbook.');
  if (via) {
    const pet = view.companions?.find((c) => c.characterId === turn.creatureId);
    if (!pet?.entityId || (via[1] !== 'familiar' && via[1] !== pet.familiar.form))
      return wait("That familiar isn't here.");
    if (!spell?.familiarTargets?.length)
      return wait(
        'Choose a Touch spell and a target within reach of your familiar. It needs its Reaction.',
      );
  }
  if (spell?.unavailable) return wait(spell.unavailable);
  if (spell?.id === 'blindness-deafness' && !sense)
    return wait('Choose Blindness or Deafness and name the target.');
  if (spell?.id === 'guidance' && !skill)
    return wait('Choose a skill. Try “I cast Guidance on myself for Perception”.');
  if (spell?.kind === 'shield')
    return wait('Use “Enable Shield” to react automatically when it will block a hit.');
  if (spell?.kind === 'line')
    return wait('Choose a compass direction for Lightning Bolt, such as northeast.');
  if (spell?.kind === 'sphere')
    return wait(
      'Choose a ' +
        spell.name +
        ' center in the Spellbook or say ' +
        spell.name +
        ' at column, row.',
    );
  if (spell?.kind === 'cube' || spell?.kind === 'cone')
    return wait('Choose north, south, east or west for ' + spell.name + '.');
  if (spell?.kind === 'teleport')
    return wait('Choose a destination in the Spellbook or say Misty Step to column, row.');
  if (spell?.kind === 'command' && !COMMAND_WORDS.some((word) => word === detail))
    return wait(
      'Choose Halt, Grovel, Flee, Approach or Drop. Try “I cast Command Halt on slot 2”.',
    );
  if (spell?.id === 'protection-from-energy' && !ENERGY_TYPES.some((type) => type === detail))
    return wait(
      'Choose Acid, Cold, Fire, Lightning or Thunder. Try “I cast Protection from Energy fire on myself”.',
    );
  if (spell?.id === 'resistance' && !RESISTANCE_TYPES.some((type) => type === detail))
    return wait('Choose a damage type. Try “I cast Resistance piercing on myself”.');
  const level = spell?.repeat
    ? (spell.slots[0] ?? spell.level)
    : cast?.[4]
      ? Number(cast[4])
      : (spell?.level ?? 0);
  const problem = spell
    ? spellProblem(spell, turn, level)
    : turn.actionUsed && !(strike && turn.extraAttacks)
      ? 'Action spent.'
      : undefined;
  if (problem) return wait(problem);
  if (spell?.repeat && cast?.[4] && Number(cast[4]) !== level)
    return wait(
      'Spiritual Weapon is already active at level ' +
        level +
        '. Repeat at that level without a slot.',
    );
  if (strike?.[1] === 'grapple' && turn.grappling) return wait(RELEASE_FIRST);
  const subject = help?.[2] ?? cast?.[3] ?? (spell?.id === 'mirror-image' ? 'myself' : undefined),
    nearest = help?.[1] ?? cast?.[2];
  const slot = subject && /^(?:(.+?) (?:in )?)??(?:slot |#|· ?)?(\d+)$/.exec(subject);
  const noun = slot ? slot[1] : subject;
  const actor = view.creatures.find((c) => c.entityId === turn.creatureId);
  const range = spell?.repeat ? Infinity : (spell?.rangeFeet ?? 5);
  const party = spellSide(spell) === 'party';
  const label = spell
    ? spell.name +
      spellEffect(skill ? skillName(skill) : detail) +
      (level ? ' · Level ' + level : '')
    : (strike?.[1] ?? 'Help');
  let choices = fight.combatants.flatMap((c, i): TargetChoice[] => {
    if (c.side !== spellSide(spell) || c.status === 'fled' || (!party && c.status !== 'fighting'))
      return [];
    const target = view.creatures.find((t) => t.entityId === c.creatureId);
    if (spell?.id === 'mirror-image' && c.creatureId !== turn.creatureId) return [];
    if (!target || (slot && i + 1 !== Number(slot[2]))) return [];
    const name = target.name.toLowerCase();
    if (noun) {
      if (['me', 'myself', 'self'].includes(noun)) {
        if (c.creatureId !== turn.creatureId) return [];
      } else if (
        !(party ? ['ally', 'friend'] : ['it', 'foe', 'enemy']).includes(noun) &&
        !(' ' + name).endsWith(' ' + noun) &&
        !name.startsWith(noun + ' ')
      )
        return [];
    }
    const feet = separation(actor, target, c.footprintDistanceFeet);
    const maneuverProblem = strike ? sizeProblem(actor, target) : undefined;
    if (spell?.id === 'spare-the-dying' && !spell.targets?.includes(target.entityId)) return [];
    const aid = aidHint(view, spell, target.entityId, level);
    // With no explicit cure, the host accepts only a single eligible condition.
    const cures = spell?.cures?.[target.entityId];
    const impliedCure = !cure && cures?.length === 1 ? cures[0] : undefined;
    const restriction = () => {
      if (aid?.problem) return unavailableTarget(aid.problem, 'Aid already active');
      if (maneuverProblem) return unavailableTarget(maneuverProblem, 'Too large');
      if (!spell && turn.blockedAdjacentTargets?.includes(target.entityId))
        return unavailableTarget('No clear path within reach.', 'Blocked');
      const familiar = spell?.familiarTargets?.includes(target.entityId);
      if (via && !familiar)
        return unavailableTarget(
          'Your familiar cannot touch that target.',
          'Familiar out of reach',
        );
      if (feet !== undefined && feet > range && !familiar)
        return unavailableTarget(
          label + ' reaches ' + range + ' ft. Target is ' + feet + ' ft away.',
          'Out of reach',
        );
      if (spell?.targets && !spell.targets.includes(target.entityId))
        return spell.cures
          ? unavailableTarget(
              'No eligible condition within touch on that target.',
              'No cure available',
            )
          : unavailableTarget('Out of range or blocked.', 'Out of range or blocked');
      if (spell?.cures && (cure ? !cures?.includes(cure) : !impliedCure))
        return unavailableTarget(
          'Choose one condition to cure in the Spellbook.',
          'Choose condition',
        );
      return { problem: undefined };
    };
    return [
      {
        name: target.name,
        slot: i + 1,
        feet,
        ...restriction(),
        ...(spell
          ? {
              cover:
                (impliedCure ? ' · Ends ' + impliedCure : undefined) ??
                aid?.label ??
                healingHint(view, spell, target.entityId) ??
                spellTargetHint(fight, spell, level, {
                  creatureId: target.entityId,
                  feet,
                  status: c.status,
                  conditions: c.conditions,
                  retainedRollEffect: c.retainedRollEffect,
                }),
            }
          : {}),
        command: spell
          ? castCommand(turn, spell, level, target.entityId, {
              ...(via ? { viaFamiliar: true } : {}),
              ...(detail ? { detail } : {}),
            })
          : {
              type: 'CombatAction',
              payload: {
                ...payload,
                action: (strike?.[1] ?? 'help') as ActionPayload['action'],
                targetId: target.entityId,
              },
            },
      },
    ];
  });
  if (!choices.length)
    return wait(
      'No matching visible ' + (party ? 'party member.' : 'foe. Check the initiative order.'),
    );
  if (nearest && choices.every((c) => c.feet !== undefined)) {
    const min = Math.min(...choices.map((c) => c.feet!));
    choices = choices.filter((c) => c.feet === min);
  }
  const warning = spellSaveHint(spell) + castCostHint(spell, level) + replacementHint(turn, spell);
  if (choices.length > 1 || !subject)
    return {
      kind: 'combat',
      choices,
      label:
        'Choose a target for ' + label + '.' + (choices.some((c) => !c.problem) ? warning : ''),
    };
  const choice = choices[0]!;
  return choice.problem
    ? wait(choice.problem)
    : {
        kind: 'combat',
        label:
          label +
          ' → ' +
          choice.name +
          ' · ' +
          choice.slot +
          (choice.cover ?? '') +
          (choice.command.type === 'CombatAction' && choice.command.payload.viaFamiliar
            ? ' via familiar · Reaction'
            : '') +
          warning,
        command: choice.command,
      };
}

const ATTACK_VERBS: Readonly<Record<string, string>> = {
  attacking: 'attack',
  shooting: 'shoot',
  stabbing: 'stab',
  striking: 'strike',
  hitting: 'hit',
};

/** Short direct orders use the same turn-bound commands as the buttons. No
 * partial matches on questions, dialogue, negation or compound requests. */
export function combatOrder(
  text: string,
  view: PlayerView,
  selected?: string,
  cunning?: CunningChoice,
): CombatOrder | undefined {
  let line = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!]$/, '')
    .replace(/’/g, "'")
    .replace(/^aldric,? (?:please )?/, '')
    .replace(
      /^(.*ready .+?) (?:when|after) (?:a foe attacks me|i(?: am|'m) attacked)$/,
      '$1 to counterattack',
    )
    .replace(/^i(?:'d| would) like to cast /, 'cast ')
    .replace(/^(.*?cast(?:ing)? .+?), targeting /, '$1 targeting ')
    .replace(
      / (?:number |slot )?(one|two|three|four|five|six|seven|eight|nine)(?=$| at level | (?:to|by|with) )/g,
      (_, word: string) =>
        ' ' +
        (1 +
          ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].indexOf(word)),
    )
    .replace(/ number (\d+)$/, ' $1')
    .replace(/^(.*?cast(?:ing)? .+? (?:on|at|targeting|against) )["“]([^"“”]+)["”]$/, '$1$2')
    .replace(/^i(?: am|'m) casting /, 'cast ')
    .replace(
      /^i(?: am|'m) (attacking|shooting|stabbing|striking|hitting) /,
      (_, verb: string) => (ATTACK_VERBS[verb] ?? verb) + ' ',
    )
    .replace(/^i(?:'ll| will| want to| am going to|'m going to)? /, '');
  const fight = view.encounter;
  const camp = campOrder(line, view);
  if (camp) return camp;
  if (!fight) {
    const cast = extendedOrder(line, view);
    if (cast) return cast;
  }
  if (fight) {
    if (
      fight.turn?.yours &&
      fight.turn.paralyzed &&
      !/^end (?:my |the )?turn$/.test(line) &&
      /^(?:cast|use|attack|shoot|dash|help|ready|search|study|influence|grapple|shove|dodge|disengage)\b/.test(
        line,
      )
    )
      return { kind: 'combat', label: 'Paralyzed. You can only end your turn.' };
    const special = specialOrder(line, view, fight, selected);
    if (special) return special;
  }
  line = line
    .replace(/^use (?:my )?sneak attack (?:on|against) /, 'sneak attack ')
    .replace(/^sneak attack (?:on|against) /, 'sneak attack ')
    .replace(/^knock (.+) out$/, 'knock out $1');
  const end = /^end (?:my |the )?turn$/.test(line);
  const attack =
    /^(attack|shoot|stab|strike|hit|sneak attack|knock out|punch|kick) (?:the )?(?:(nearest|closest) )?([\p{L}\d #·'-]+?)(?: with (?:my |the )?([\p{L} '-]+))?$/u.exec(
      line,
    );
  if (
    attack &&
    /\b(?:if|when|unless|then|after|before|and|or|not|without|until|instead)\b/.test(line)
  )
    return;
  if (!fight) {
    const actor = view.creatures.find((c) => view.you.characterIds.includes(c.entityId) && !c.down);
    const foes = view.creatures.filter((c) => c.faction === 'hostile' && !c.down);
    // Start only initiative. Position, targets and action availability can
    // all change before this character's turn. Never queue an attack here.
    const subject = attack?.[3];
    const aggression =
      subject &&
      foes.some(
        (c) =>
          ['foe', 'enemy'].includes(subject) ||
          (' ' + c.name.toLowerCase()).endsWith(' ' + subject),
      );
    if (actor && foes.length && (/^(?:roll initiative|start combat)$/.test(line) || aggression))
      return {
        kind: 'combat',
        label: aggression
          ? 'Roll initiative first. Choose your attack on your turn.'
          : 'Roll initiative',
        command: { type: 'StartEncounter', payload: { characterId: actor.entityId } },
      };
    return;
  }
  const action = actionOrder(line, view, fight);
  if (action) return action;
  if (!end && !attack) return;
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const turn = fight.turn;
  if (fight.roll) return wait('Finish the pending roll first.');
  if (!turn?.yours) return wait('Wait for your turn.');
  const payload = { characterId: turn.creatureId, turnId: turn.turnId };
  if (end) return { kind: 'combat', label: 'End turn', command: { type: 'EndTurn', payload } };
  if (!attack) return;
  if (turn.paralyzed) return wait('Paralyzed. You can only end your turn.');
  const [, verb, nearest, subject, weapon] = attack;
  const slot = /^(?:(.+?) (?:in )?)??(?:slot |#|· ?)?(\d+)$/.exec(subject!);
  const noun = slot ? slot[1] : subject;
  const actor = view.creatures.find((c) => c.entityId === turn.creatureId);
  const targets = fight.combatants.flatMap((c, index) => {
    if (c.side !== 'foes' || c.status !== 'fighting') return [];
    const creature = view.creatures.find((v) => v.entityId === c.creatureId);
    if (!creature) return [];
    const name = creature.name.toLowerCase();
    if (
      noun &&
      !['it', 'foe', 'enemy'].includes(noun) &&
      name !== noun &&
      !name.endsWith(' ' + noun)
    )
      return [];
    return [
      {
        creature,
        number: index + 1,
        feet: separation(actor, creature, c.footprintDistanceFeet),
        target: c,
      },
    ];
  });
  if (!targets.length && noun) return;
  let matches = targets;
  if (nearest) {
    if (targets.some((t) => t.feet === undefined))
      return wait('Choose a target by its initiative number.');
    const min = Math.min(...targets.map((t) => t.feet!));
    matches = targets.filter((t) => t.feet === min);
  }
  if (slot) matches = matches.filter((t) => t.number === Number(slot[2]));
  if (!matches.length) return wait('No matching foe in that slot. Check the initiative order.');
  const fist = verb === 'punch' || verb === 'kick';
  const attacks: AttackOption[] = fist
    ? [unarmedStrike(turn)]
    : fight.attacks.filter(
        (a) =>
          (!weapon || a.name.toLowerCase() === weapon) &&
          (verb !== 'shoot' || a.type === 'ranged') &&
          ((verb !== 'stab' && verb !== 'knock out') || a.type === 'melee') &&
          (!turn.actionUsed || a.extraAttack || a.offhand),
      );
  const eligible =
    verb === 'sneak attack'
      ? attacks.filter((a) => matches.some((m) => a.sneak?.targets.includes(m.creature.entityId)))
      : attacks;
  const choice =
    eligible.length === 1
      ? eligible[0]
      : (eligible.find((a) => a.attackId === selected) ??
        (verb === 'sneak attack' ? eligible[0] : undefined));
  if (!choice && verb === 'sneak attack')
    return wait(
      'No matching Sneak Attack. Check for Advantage or an ally beside the foe, and avoid Disadvantage.',
    );
  if (turn.actionUsed && !choice?.extraAttack && !choice?.offhand)
    return wait(
      turn.extraAttacks
        ? 'Choose a different weapon or an unarmed strike for Extra Attack.'
        : 'Action spent. Move or end your turn.',
    );
  if (!choice) return wait('Choose a weapon from the combat panel or name it after “with”.');
  const fixed =
    fist || ((eligible.length === 1 || verb === 'sneak attack') && fight.attacks.length > 1)
      ? { fixedWeapon: choice.attackId }
      : {};
  const attacker = attackerHint(fight);
  const choices = matches.map(({ creature, number, feet, target }): TargetChoice => {
    const restriction =
      weaponRestriction(choice, feet, creature.entityId) ??
      (verb === 'sneak attack' && !choice.sneak?.targets.includes(creature.entityId)
        ? unavailableTarget('Sneak Attack unavailable.', 'Sneak Attack unavailable')
        : undefined);
    const hint = restriction
      ? ''
      : sneakText(choice, target, cunning) +
        attackTargetHint(choice, {
          creatureId: target.creatureId,
          feet,
          conditions: target.conditions,
        }) +
        attacker;
    return {
      name: creature.name,
      slot: number,
      feet,
      ...(hint ? { cover: hint } : {}),
      ...(restriction ?? { problem: undefined }),
      command: {
        type: 'CombatAttack',
        payload: {
          ...payload,
          targetId: creature.entityId,
          attackId: choice.attackId,
          ...(verb === 'sneak attack' ? { sneak: true } : {}),
          ...(verb === 'knock out' ? { nonlethal: true } : {}),
          ...(choice.offhand ? { bonusAttack: true } : {}),
        },
      },
    };
  });
  if (choices.length > 1)
    return {
      kind: 'combat',
      label: 'Which target? Attack with ' + choice.name + '.',
      choices,
      ...fixed,
    };
  const target = choices[0]!;
  if (target.problem) return { ...wait(target.problem), ...fixed };
  return {
    kind: 'combat',
    ...fixed,
    label:
      choice.name +
      (verb === 'knock out' ? ' · Knock out' : '') +
      ' → ' +
      target.name +
      ' · ' +
      target.slot +
      (target.cover ?? ''),
    command: target.command,
  };
}

export type CombatItem = Extract<
  TranscriptItem,
  { kind: 'combat-action' | 'encounter' | 'initiative' | 'attack' | 'damage' | 'fled' }
>;

const OUTCOMES: Readonly<Record<EncounterOutcome, string>> = {
  victory: 'the foes are beaten',
  'foes-fled': 'the foes fled',
  defeat: 'your side has fallen',
  stopped: 'the fight was stopped',
};

function diceText(dice: CombatDice): string {
  const kept = (dice.bane ? dice.kept.slice(0, -1) : dice.kept)
    .map((face) => (dice.greatWeaponFighting && face < 3 ? face + '→3' : String(face)))
    .join(' + ');
  const penalty = dice.bane ? ' − ' + dice.kept.at(-1) + ' (Bane)' : '';
  const mod =
    dice.modifierTotal === 0
      ? ''
      : dice.modifierTotal > 0
        ? ` + ${dice.modifierTotal}`
        : ` − ${-dice.modifierTotal}`;
  const n = recordedWeaponSets(dice)?.n;
  const faces = dice.rawDice.map((d) => d.value);
  const rolled = n
    ? ' (Savage Attacker · ' +
      faces.slice(0, n).join(' + ') +
      ' or ' +
      faces.slice(n, 2 * n).join(' + ') +
      ')'
    : faces.length > dice.kept.length
      ? ' (rolled ' + faces.join(', ') + ')'
      : '';
  const how = dice.method === 'manual' ? ', own dice' : dice.initiatedBy === 'system' ? '' : '';
  return `${kept}${penalty}${mod} = ${dice.total}${rolled}${how}`;
}

/** One line of the table's record for a combat transcript item. */
export function combatLogText(item: CombatItem, nameOf: (id: string) => string): string {
  switch (item.kind) {
    case 'encounter':
      return item.change === 'started'
        ? `Roll Initiative! ${item.name} begins.`
        : `The fight is over: ${OUTCOMES[item.outcome ?? 'stopped']}.`;
    case 'initiative':
      return `${nameOf(item.creatureId)} rolls Initiative: ${diceText(item.dice)}.`;
    case 'attack': {
      const edge =
        item.edge === 'advantage'
          ? ' with Advantage'
          : item.edge === 'disadvantage'
            ? ' with Disadvantage'
            : '';
      const result = item.critical ? 'a Critical Hit!' : item.hit ? 'a hit.' : 'a miss.';
      const ac = item.armorClass !== undefined ? ` against AC ${item.armorClass}` : '';
      const cover = coverHint(
        item.threeQuartersCover
          ? THREE_QUARTERS_COVER_BONUS
          : item.halfCover
            ? HALF_COVER_BONUS
            : 0,
      );
      return `${nameOf(item.attackerId)} attacks ${nameOf(item.targetId)} with ${item.attackName}${edge}: ${diceText(item.dice)}${ac}${cover}, ${result}`;
    }
    case 'combat-action':
      if (item.rollKind === 'medicine' && item.targetId)
        return (
          nameOf(item.creatureId) + ' helps ' + nameOf(item.targetId) + ' · ' + item.label + '.'
        );
      return (
        nameOf(item.creatureId) +
        ' ' +
        item.label +
        (item.dice && !item.rollKind ? ' (healing roll ' + diceText(item.dice) + ')' : '') +
        (item.targetId ? ' → ' + nameOf(item.targetId) : '') +
        '.'
      );
    case 'damage': {
      const how = item.dice ? ` (${diceText(item.dice)})` : '';
      const down = item.down ? ` ${nameOf(item.targetId)} goes down.` : '';
      const absorbed = item.absorbed ? ` Temporary HP absorb ${item.absorbed}.` : '';
      const slow = item.slow ? ' Slow reduces Speed by 10 ft until the wielder’s next turn.' : '';
      return `${nameOf(item.targetId)} takes ${item.amount} ${item.damageType} damage${how}.${absorbed}${down}${slow}`;
    }
    case 'fled':
      return `${nameOf(item.creatureId)} flees the fight.`;
  }
}

/** "Initiative", "Shortsword attack on the rat", "Shortsword damage". */
export function combatRollLabel(roll: PendingCombatRoll, view: PlayerView | undefined): string {
  const name = (id: string | undefined) =>
    view?.creatures.find((creature) => creature.entityId === id)?.name ?? 'the target';
  switch (roll.kind) {
    case 'initiative':
      return 'Initiative';
    case 'attack':
      return `${roll.attackName ?? 'Attack'} against ${name(roll.targetId)}`;
    case 'healing':
      return (
        roll.attackName +
        ' healing for ' +
        (roll.spell?.targets?.length
          ? roll.spell.targets.map(name).join(', ')
          : name(roll.targetId))
      );
    case 'damage': {
      const half = roll.uncannyDodge
        ? ' (Uncanny Dodge, half damage)'
        : !roll.spell?.half
          ? ''
          : roll.attackId === 'inflict-wounds'
            ? ' (Constitution save, half damage)'
            : ' (Potent Cantrip, half damage)';
      const critical = roll.critical ? ' (Critical Hit: dice doubled)' : '';
      return `${roll.attackName ?? ''} damage${half}${critical}`.trim();
    }
  }
}

export interface CombatantRow {
  readonly maneuverProblem: string | undefined;
  readonly creatureId: string;
  readonly name: string;
  readonly side: 'party' | 'foes';
  readonly initiative: number | undefined;
  readonly feet: number | undefined;
  readonly status: 'fighting' | 'down' | 'fled';
  readonly health: 'unhurt' | 'hurt' | 'bloodied' | 'down';
  readonly hitPoints:
    | {
        readonly current: number;
        readonly maximum: number;
        readonly temporary?: number | undefined;
      }
    | undefined;
  readonly armorClass: number | undefined;
  readonly conditions?: string[] | undefined;
  readonly retainedRollEffect?: 'bless' | 'bane' | undefined;
  readonly reactionSpent?: true | undefined;
  readonly active: boolean;
  readonly yours: boolean;
}

type ShiftAction = false | 'second-wind' | 'remarkable-athlete' | 'withdraw';

export interface CombatModel {
  readonly encounter: ReadonlySignal<EncounterView | undefined>;
  readonly rows: ReadonlySignal<readonly CombatantRow[]>;
  readonly objects: ReadonlySignal<PlayerView['objects']>;
  /** The line under the title: whose turn, or what everyone is waiting for. */
  readonly status: ReadonlySignal<string>;
  /** Your character whose turn it is, when it is your turn and nothing is waiting to be rolled. */
  readonly yourTurn: ReadonlySignal<string | undefined>;
  /** The attack a click on a foe uses: the one chosen, else the first. */
  readonly attackId: ReadonlySignal<string | undefined>;
  readonly chooseAttack: (attackId: string) => void;
  readonly reckless: ReadonlySignal<boolean>;
  readonly chooseReckless: (enabled: boolean) => void;
  readonly gripId: ReadonlySignal<string | undefined>;
  readonly savageId: ReadonlySignal<string | undefined>;
  readonly tripId: ReadonlySignal<string | undefined>;
  readonly cunning: ReadonlySignal<CunningChoice>;
  readonly chooseTrip: (id: string | undefined) => void;
  readonly poisonId: ReadonlySignal<string | undefined>;
  readonly choosePoison: (id: string | undefined) => void;
  readonly withdrawId: ReadonlySignal<string | undefined>;
  readonly chooseWithdraw: (id: string | undefined) => void;
  readonly greatId: ReadonlySignal<string | undefined>;
  readonly chooseGreat: (id: string | undefined) => void;
  readonly chooseSavage: (id: string | undefined) => void;
  readonly chooseGrip: (id: string | undefined) => void;
  readonly masteryId: ReadonlySignal<string | undefined>;
  readonly pushDistance: (id: string) => 0 | 5 | 10;
  readonly choosePush: (id: string, feet: 0 | 5 | 10) => void;
  readonly cleaveTarget: (id: string) => string;
  readonly chooseCleave: (id: string, target: string) => void;
  readonly chooseMastery: (id: string | undefined) => void;
  readonly submitAttack: (command: Extract<CommandInput, { type: 'CombatAttack' }>) => void;
  /** Foes you could attack now (the session checks reach). */
  readonly targets: ReadonlySignal<readonly { readonly id: string; readonly name: string }[]>;
  /** A visible hostile creature and no fight yet: you may start one. */
  readonly canStart: ReadonlySignal<boolean>;
  readonly isHost: ReadonlySignal<boolean>;
  readonly start: () => void;
  readonly attack: (targetId: string, weaponId?: string, nonlethal?: boolean) => void;
  readonly act: (command: Extract<CommandInput, { type: 'CombatAction' }>) => void;
  readonly dash: () => void;
  readonly endTurn: () => void;
  readonly beginCasting: (characterId: string, seq: number, choice: ExtendedChoice) => void;
  readonly tableView: ReadonlySignal<PlayerView | undefined>;
  readonly areaPreview: ReadonlySignal<
    | {
        spell: CombatSpell;
        direction?: string;
        landing?: { col: number; row: number; feet: number };
        cells: readonly { col: number; row: number }[];
        allies: readonly string[];
        targets: readonly string[];
      }
    | undefined
  >;
  readonly previewArea: (
    spell: CombatSpell,
    choice?: string | { col: number; row: number },
  ) => void;
  /** Choose the destination on the board. Any change of view cancels this choice. */
  readonly shifting: ReadonlySignal<ShiftAction>;
  readonly chooseShift: (active: ShiftAction) => void;
  readonly rest: (payload: CommandOf<'LongRest'>['payload']) => void;
  readonly recoverAmmo: (payload: CommandOf<'RecoverAmmunition'>['payload']) => void;
  readonly equip: (payload: CommandOf<'EquipItem'>['payload']) => void;
  readonly survival: (payload: CommandOf<'SurvivalAction'>['payload']) => void;
  readonly recover: (payload: CommandOf<'Recover'>['payload']) => void;
  readonly exhaustion: (payload: CommandOf<'SetExhaustion'>['payload']) => void;
  readonly familiar: (payload: CommandOf<'FamiliarOrder'>['payload']) => void;
  readonly finishCasting: (characterId: string, castingId: number, complete: boolean) => void;
  readonly setCondition: (
    targetId: string,
    condition: CommandOf<'SetCombatCondition'>['payload']['condition'],
    active: boolean,
  ) => void;
  readonly stop: () => void;
}

export function createCombatModel(deps: {
  readonly ui: UiState;
  readonly submit: (command: CommandInput) => void;
}): CombatModel {
  const view = () => deps.ui.view.value;
  const encounter = computed(() => view()?.encounter ?? undefined);
  const nameOf = (id: string) =>
    view()?.creatures.find((creature) => creature.entityId === id)?.name ?? id;
  const mine = (id: string) => {
    const current = view();
    return (
      current?.creatures.find((c) => c.entityId === id)?.controlledBy === current?.you.playerId
    );
  };
  const chosenAttack = signal<string | undefined>(undefined);
  const shiftFrom = signal<{ view: PlayerView; action: ShiftAction } | undefined>(undefined);
  const shifting = computed<ShiftAction>(() => {
    const step = shiftFrom.value;
    return step && step.view === view() ? step.action : false;
  });
  const selectedArea = signal<
    | { spell: CombatSpell; choice: string | { col: number; row: number }; view: PlayerView }
    | undefined
  >(undefined);
  const areaPreview = computed(() => {
    const chosen = selectedArea.value,
      current = view(),
      fight = current?.encounter;
    if (
      !chosen ||
      current !== chosen.view ||
      !fight?.turn?.yours ||
      fight.roll ||
      !fight.spells?.includes(chosen.spell)
    )
      return undefined;
    const { choice, spell } = chosen;
    if (typeof choice !== 'string') {
      if (spell.kind !== 'teleport' || current.attention) return undefined;
      const landing = spell.destinations?.find((d) => d.col === choice.col && d.row === choice.row);
      if (!landing) return undefined;
      return {
        spell,
        landing,
        cells: [{ col: landing.col, row: landing.row }],
        targets: [],
        allies: [],
      };
    }
    const area = spell.areas?.find((a) => a.direction === choice);
    if (!area) return undefined;
    const allies = blastAllies(fight, area.targets);
    return {
      spell: chosen.spell,
      direction: choice,
      cells: area.cells ?? [],
      targets: area.targets,
      allies,
    };
  });

  const rows = computed<readonly CombatantRow[]>(() => {
    const current = encounter.value;
    if (!current) return [];
    const creatures = view()?.creatures;
    const actor = creatures?.find((c) => c.entityId === current.turn?.creatureId);
    return current.combatants.map((c) => {
      const target =
        current.turn?.yours && current.turn.creatureId !== c.creatureId
          ? creatures?.find((t) => t.entityId === c.creatureId)
          : undefined;
      return {
        feet: separation(actor, target, c.footprintDistanceFeet),
        maneuverProblem: c.side === 'foes' ? sizeProblem(actor, target) : undefined,
        creatureId: c.creatureId,
        name: nameOf(c.creatureId),
        side: c.side,
        initiative: c.initiative,
        status: c.status,
        health: c.health,
        hitPoints: c.hitPoints,
        armorClass: c.armorClass,
        conditions: c.conditions,
        retainedRollEffect: c.retainedRollEffect,
        reactionSpent: c.reactionSpent,
        active: current.turn?.creatureId === c.creatureId,
        yours: mine(c.creatureId),
      };
    });
  });

  const yourTurn = computed(() => {
    const current = encounter.value;
    if (!current?.turn?.yours || current.roll || view()?.attention) return undefined;
    return current.turn.creatureId;
  });

  // The Spellbook, initiative buttons, board and typed orders all use the
  // same one-shot choice. Never add it to a replacement turn or another attack.
  const recklessView = signal<PlayerView | undefined>(undefined);
  const reckless = computed(
    () => !!yourTurn.value && !!encounter.value?.turn?.canReckless && recklessView.value === view(),
  );
  type StrikeOption = 'grip' | 'mastery' | 'savage' | 'great' | 'trip' | 'withdraw' | 'poison';
  const nextStrike = signal<
    | ({ view: PlayerView; id: string; pushFeet?: 0 | 5 | 10; cleaveTargetId?: string } & Partial<
        Record<StrikeOption, boolean>
      >)
    | undefined
  >(undefined);
  const selected = computed(() => {
    const choice = nextStrike.value;
    return choice && choice.view === view() && yourTurn.value ? choice : undefined;
  });
  const choiceFor = (option: StrikeOption) =>
    computed(() => (selected.value?.[option] ? selected.value.id : undefined));
  const gripId = choiceFor('grip'),
    masteryId = choiceFor('mastery'),
    greatId = choiceFor('great'),
    tripId = choiceFor('trip'),
    poisonId = choiceFor('poison'),
    withdrawId = choiceFor('withdraw'),
    savageId = choiceFor('savage');
  function chooseStrikeOption(option: StrikeOption, id: string | undefined) {
    const current = view();
    const weapon = current?.encounter?.attacks.find((a) => a.attackId === id);
    const allowed =
      weapon &&
      (option === 'grip'
        ? weapon.twoHandedDamage
        : option === 'mastery'
          ? masteryHint(weapon)
          : option === 'great'
            ? weapon.greatWeaponFighting && (!weapon.twoHandedDamage || gripId.value === id)
            : option === 'trip'
              ? weapon.sneak?.trip?.targets.length
              : option === 'poison'
                ? weapon.sneak?.poisonDc
                : option === 'withdraw'
                  ? weapon.sneak?.withdrawFeet
                  : weapon.savageAttacker);
    const prior = selected.value;
    if (id && current && yourTurn.value && allowed) {
      chosenAttack.value = id;
      nextStrike.value = {
        ...(prior?.id === id ? prior : {}),
        view: current,
        id,
        ...(['trip', 'poison', 'withdraw'].includes(option)
          ? { trip: false, withdraw: false, poison: false }
          : {}),
        [option]: true,
      };
    } else if (prior)
      nextStrike.value = {
        ...prior,
        [option]: false,
        ...(option === 'grip' ? { great: false } : {}),
      };
  }
  function cleaveTarget(id: string) {
    return selected.value?.id === id ? (selected.value.cleaveTargetId ?? '') : '';
  }
  function pushDistance(id: string) {
    return selected.value?.id === id ? (selected.value.pushFeet ?? 0) : 0;
  }
  function submitAttack(command: Extract<CommandInput, { type: 'CombatAttack' }>) {
    const { attackId, characterId, turnId } = command.payload;
    const active = characterId === yourTurn.value && turnId === encounter.value?.turn?.turnId;
    const weapon = active
      ? encounter.value?.attacks.find((w) => w.attackId === attackId)
      : undefined;
    const pushFeet = pushDistance(attackId);
    const second = cleaveTarget(attackId);
    const options = {
      ...(active && reckless.value ? { reckless: true as const } : {}),
      ...(weapon?.twoHandedDamage && gripId.value === attackId ? { twoHanded: true as const } : {}),
      ...(weapon?.greatWeaponFighting &&
      greatId.value === attackId &&
      (!weapon.twoHandedDamage || gripId.value === attackId)
        ? { greatWeaponFighting: true as const }
        : {}),
      ...(weapon?.sneak?.trip?.targets.includes(command.payload.targetId) &&
      tripId.value === attackId &&
      command.payload.sneak !== false
        ? { cunningTrip: true as const }
        : {}),
      ...(weapon?.sneak?.poisonDc &&
      weapon.sneak.targets.includes(command.payload.targetId) &&
      poisonId.value === attackId &&
      command.payload.sneak !== false
        ? { cunningPoison: true as const }
        : {}),
      ...(weapon?.sneak?.withdrawFeet &&
      weapon.sneak.targets.includes(command.payload.targetId) &&
      withdrawId.value === attackId &&
      command.payload.sneak !== false
        ? { cunningWithdraw: true as const }
        : {}),
      ...(weapon?.savageAttacker && savageId.value === attackId
        ? { savageAttacker: true as const }
        : {}),
      ...(masteryId.value === attackId && weapon?.slow ? { slow: true as const } : {}),
      ...(masteryId.value === attackId && weapon?.grazeDamage ? { graze: true as const } : {}),
      ...(masteryId.value === attackId && weapon?.toppleDc ? { topple: true as const } : {}),
      ...(pushFeet && weapon?.pushTargets?.includes(command.payload.targetId) ? { pushFeet } : {}),
      ...(second &&
      weapon?.cleaveTargets?.some(
        (pair) => pair.second === second && pair.first.includes(command.payload.targetId),
      )
        ? { cleaveTargetId: second }
        : {}),
    };
    recklessView.value = undefined;
    nextStrike.value = undefined;
    deps.submit({ ...command, payload: { ...command.payload, ...options } });
  }

  const attackId = computed(() => {
    const attacks =
      encounter.value?.attacks.filter(
        (a) => !encounter.value?.turn?.actionUsed || a.extraAttack || a.offhand,
      ) ?? [];
    const chosen = chosenAttack.value;
    return attacks.some((a) => a.attackId === chosen) ? chosen : attacks[0]?.attackId;
  });

  const status = computed(() => {
    const current = encounter.value;
    if (!current) return '';
    if (current.roll) {
      const who = nameOf(current.roll.creatureId);
      return current.roll.yours ? 'Your roll.' : `Waiting for ${who} to roll.`;
    }
    if (current.round === 0) return 'Rolling Initiative…';
    const attention = view()?.attention;
    if (attention)
      return (
        TERMS.gameMasterShort + (attention.phase === 'presenting' ? ' narrating…' : ' deciding…')
      );
    const turn = current.turn;
    if (!turn) return '';
    if (turn.yours) {
      const action =
        (turn.actionUsed ? 'action used' : 'action ready') +
        (turn.extraAttacks ? ', Extra Attack ready' : '');
      return `Round ${current.round}. Your turn: ${turn.movementLeftFeet} ft of movement left, ${action}.`;
    }
    return `Round ${current.round}. ${nameOf(turn.creatureId)}’s turn.`;
  });

  const targets = computed(() => {
    const current = encounter.value;
    if (!current) return [];
    return current.combatants
      .filter((c) => c.side === 'foes' && c.status === 'fighting')
      .map((c) => ({ id: c.creatureId, name: nameOf(c.creatureId) }));
  });

  /** The character of yours who would start a fight: the first one who is up. */
  const ownCharacter = () => {
    const current = view();
    return current?.creatures.find((c) => c.controlledBy === current.you.playerId && !c.down)
      ?.entityId;
  };

  const canStart = computed(() => {
    const current = view();
    if (!current || current.encounter) return false;
    return (
      ownCharacter() !== undefined &&
      current.creatures.some((c) => c.faction === 'hostile' && !c.down)
    );
  });

  return {
    encounter,
    rows,
    objects: computed(() => view()?.objects ?? []),
    status,
    yourTurn,
    attackId,
    reckless,
    chooseReckless(enabled) {
      recklessView.value = enabled && encounter.value?.turn?.canReckless ? view() : undefined;
    },
    gripId,
    masteryId,
    tripId,
    cunning: computed(() => ({
      tripId: tripId.value,
      poisonId: poisonId.value,
      withdrawId: withdrawId.value,
    })),
    chooseTrip: (id) => chooseStrikeOption('trip', id),
    poisonId,
    choosePoison: (id) => chooseStrikeOption('poison', id),
    withdrawId,
    chooseWithdraw: (id) => chooseStrikeOption('withdraw', id),
    savageId,
    greatId,
    chooseGreat: (id) => chooseStrikeOption('great', id),
    submitAttack,
    chooseGrip: (id) => chooseStrikeOption('grip', id),
    chooseMastery: (id) => chooseStrikeOption('mastery', id),
    cleaveTarget,
    chooseCleave(id, second) {
      const current = view(),
        options = current?.encounter?.attacks.find((w) => w.attackId === id)?.cleaveTargets;
      if (
        !current ||
        !yourTurn.value ||
        !options ||
        (second && !options.some((o) => o.second === second))
      )
        return;
      const prior = selected.value;
      chosenAttack.value = id;
      nextStrike.value = {
        ...(prior?.id === id ? prior : {}),
        view: current,
        id,
        cleaveTargetId: second,
      };
    },
    pushDistance,
    choosePush(id, feet) {
      const current = view();
      if (
        !current ||
        !yourTurn.value ||
        !current.encounter?.attacks.find((w) => w.attackId === id)?.pushTargets?.length
      )
        return;
      const prior = selected.value;
      chosenAttack.value = id;
      nextStrike.value = { ...(prior?.id === id ? prior : {}), view: current, id, pushFeet: feet };
    },
    chooseSavage: (id) => chooseStrikeOption('savage', id),
    chooseAttack(id) {
      if (selected.value?.id !== id) nextStrike.value = undefined;
      chosenAttack.value = id;
    },
    targets,
    canStart,
    isHost: computed(() => view()?.you.isHost ?? false),
    start() {
      const characterId = ownCharacter();
      if (characterId) deps.submit({ type: 'StartEncounter', payload: { characterId } });
    },
    attack(targetId, weaponId, nonlethal) {
      const characterId = yourTurn.value;
      const chosen = weaponId ?? attackId.value;
      const current = encounter.value;
      const turnId = current?.turn?.turnId;
      const weapon: AttackOption | undefined =
        chosen === 'unarmed-strike' && current?.turn
          ? unarmedStrike(current.turn)
          : current?.attacks.find((a) => a.attackId === chosen);
      const target = rows.value.find(
        (r) => r.creatureId === targetId && r.side === 'foes' && r.status === 'fighting',
      );
      if (
        !characterId ||
        !weapon ||
        !target ||
        !turnId ||
        (current?.turn?.actionUsed && !weapon.extraAttack && !weapon.offhand)
      )
        return;
      const problem = reachHint(weapon, target.feet, targetId);
      if (problem) {
        deps.ui.notify(problem);
        return;
      }
      // The turn id binds the choice to this turn: sent late, it is refused, not replayed.
      submitAttack({
        type: 'CombatAttack',
        payload: {
          characterId,
          targetId,
          attackId: weapon.attackId,
          turnId,
          ...(nonlethal ? { nonlethal: true } : {}),
          ...(weapon.offhand ? { bonusAttack: true } : {}),
        },
      });
    },
    act(command) {
      const { characterId, turnId } = command.payload;
      if (characterId === yourTurn.value && turnId === encounter.value?.turn?.turnId)
        deps.submit(command);
    },
    dash() {
      const characterId = yourTurn.value;
      const turnId = encounter.value?.turn?.turnId;
      if (characterId && turnId)
        deps.submit({ type: 'CombatDash', payload: { characterId, turnId } });
    },
    endTurn() {
      const characterId = yourTurn.value;
      const turnId = encounter.value?.turn?.turnId;
      if (characterId && turnId) deps.submit({ type: 'EndTurn', payload: { characterId, turnId } });
    },
    beginCasting(characterId, seq, choice) {
      deps.submit({ type: 'BeginCasting', payload: { characterId, seq, choice } });
    },
    tableView: deps.ui.view,
    shifting,
    chooseShift(active) {
      const current = view(),
        turn = current?.encounter?.turn;
      if (
        active &&
        current &&
        turn?.yours &&
        (active === 'withdraw'
          ? turn.withdraw
          : active === 'remarkable-athlete'
            ? turn.criticalMove
            : turn.tacticalShiftFeet) &&
        !current.encounter?.roll &&
        !current.attention
      ) {
        deps.ui.selectedCreatureId.value = turn.creatureId;
        shiftFrom.value = { view: current, action: active };
      } else shiftFrom.value = undefined;
    },
    areaPreview,
    previewArea(spell, choice) {
      const current = view();
      if (choice && current) selectedArea.value = { view: current, spell, choice };
      else if (selectedArea.peek()?.spell === spell) selectedArea.value = undefined;
    },
    rest(payload) {
      deps.submit({ type: 'LongRest', payload });
    },
    recoverAmmo(payload) {
      deps.submit({ type: 'RecoverAmmunition', payload });
    },
    equip(payload) {
      deps.submit({ type: 'EquipItem', payload });
    },
    survival(payload) {
      deps.submit({ type: 'SurvivalAction', payload });
    },
    recover(payload) {
      deps.submit({ type: 'Recover', payload });
    },
    exhaustion(payload) {
      deps.submit({ type: 'SetExhaustion', payload });
    },
    familiar(payload) {
      deps.submit({ type: 'FamiliarOrder', payload });
    },
    finishCasting(characterId, castingId, complete) {
      deps.submit({ type: 'FinishCasting', payload: { characterId, castingId, complete } });
    },
    setCondition(targetId, condition, active) {
      const turnId = encounter.value?.turn?.turnId;
      if (turnId)
        deps.submit({
          type: 'SetCombatCondition',
          payload: { turnId, targetId, condition, active },
        });
    },
    stop() {
      const current = encounter.value;
      if (current)
        deps.submit({ type: 'EndEncounter', payload: { encounterId: current.encounterId } });
    },
  };
}

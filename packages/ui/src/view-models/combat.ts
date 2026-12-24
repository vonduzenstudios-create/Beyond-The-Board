import type {
  AttackOption,
  CreatureView,
  Command,
  CombatDice,
  CombatSpell,
  EncounterOutcome,
  EncounterView,
  PendingCombatRoll,
  PlayerView,
  TranscriptItem,
} from '@btb/protocol';
import { computed, signal, type ReadonlySignal } from '@preact/signals-core';
import { UNITS_PER_CELL } from '@btb/core';
import { footprintCells } from '@btb/rules';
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
    { type: 'CombatAttack' | 'CombatAction' | 'CombatDash' | 'EndTurn' | 'StartEncounter' }
  >;
}

// Visible single-cell creatures only. The session still checks reach, walls
// and every other condition when the player actually requests a roll.
function separation(actor: CreatureView | undefined, target: CreatureView | undefined) {
  if (!actor || !target || footprintCells(actor.size) > 1 || footprintCells(target.size) > 1)
    return undefined;
  const cell = (n: number) => Math.floor(n / UNITS_PER_CELL);
  return (
    5 *
    Math.max(
      Math.abs(cell(actor.position.x) - cell(target.position.x)),
      Math.abs(cell(actor.position.z) - cell(target.position.z)),
    )
  );
}

export function reachHint(weapon: AttackOption, feet: number | undefined) {
  const limit = weapon.type === 'melee' ? (weapon.reachFeet ?? 5) : weapon.range?.long;
  if (feet !== undefined && limit !== undefined && feet > limit)
    return (
      weapon.name +
      ' reaches ' +
      limit +
      ' ft. Target is ' +
      feet +
      ' ft away. Move closer or switch weapons.'
    );
  return undefined;
}

type Turn = NonNullable<EncounterView['turn']>;
export function spellProblem(spell: CombatSpell, turn: Turn, level: number) {
  if (spell.bonus ? turn.bonusUsed : turn.actionUsed)
    return spell.bonus ? 'Bonus Action spent.' : 'Action spent.';
  if (spell.level && turn.slotUsed)
    return 'One spell slot per turn. You can still use a cantrip if you have an action.';
  if (!spell.slots.includes(level))
    return spell.slots.length && spell.level
      ? 'No slot at that level. Choose an available level in the Spellbook.'
      : 'No slot available at that level.';
  return undefined;
}

export function castCommand(turn: Turn, spell: CombatSpell, level: number, targetId: string) {
  return {
    type: 'CombatAction' as const,
    payload: {
      characterId: turn.creatureId,
      turnId: turn.turnId,
      action: 'cast' as const,
      spellId: spell.id,
      source: spell.source,
      level,
      targetId,
    },
  };
}

function actionOrder(
  line: string,
  view: PlayerView,
  fight: EncounterView,
): CombatOrder | undefined {
  // Direct orders only. Questions and conditional plans stay with Aldric.
  if (
    /[?"“”]|\b(if|when|unless|then|after|before|and|or|not|without|until|instead|might|would|could)\b/.test(
      line,
    )
  )
    return;
  const cast =
    /^(?:cast|casting|use) (?:my )?([\p{L} '-]+?)(?: (?:at|on|against|targeting|toward|towards) (?:the )?(?:(nearest|closest|closer) )?([\p{L}\d #·'-]+?))?(?: (?:at |using (?:a )?)?level (\d)(?: slot)?)?$/u.exec(
      line,
    );
  const tactic =
    /^(?:(?:take|use) (?:the |my )?)?(?:(bonus) (?:action (?:to )?)?)?(dodge|disengage|dash)(?: action)?$/.exec(
      line,
    );
  const help =
    /^(?:help (?:attack|against)|distract|(?:use |take )(?:the )?help(?: action)?(?: to distract)?) (?:the )?(?:(nearest|closest) )?([\p{L}\d #·'-]+)$/u.exec(
      line,
    );
  if (tactic?.[2] === 'dash' && !tactic[1]) return;
  const name = cast?.[1]?.trim().replace(/[- ]/g, '');
  const spells =
    fight.spells?.filter((s) => s.name.toLowerCase().replace(/[- ]/g, '') === name) ?? [];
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
    if (bonus && (!turn.cunningAction || action === 'dodge'))
      return wait('Cunning Action is required for a bonus Dash or Disengage.');
    if (bonus ? turn.bonusUsed : turn.actionUsed)
      return wait(bonus ? 'Bonus Action spent.' : 'Action spent.');
    if (action === 'disengage' && turn.disengaged) return wait('Already disengaged.');
    return {
      kind: 'combat',
      label: line,
      command: { type: 'CombatAction', payload: { ...payload, action, bonus } },
    };
  }
  if (!spell && !help)
    return wait('That spell is not available here. Check the Spellbook for combat spells.');
  if (spells.length > 1) return wait('Choose the casting source in your Spellbook.');
  const level = cast?.[4] ? Number(cast[4]) : (spell?.level ?? 0);
  const problem = spell
    ? spellProblem(spell, turn, level)
    : turn.actionUsed
      ? 'Action spent.'
      : undefined;
  if (problem) return wait(problem);
  const subject = help?.[2] ?? cast?.[3],
    nearest = help?.[1] ?? cast?.[2];
  const slot = subject && /^(?:(.+?) (?:in )?)??(?:slot |#|· ?)?(\d+)$/.exec(subject);
  const noun = slot ? slot[1] : subject;
  const actor = view.creatures.find((c) => c.entityId === turn.creatureId);
  const range = spell?.rangeFeet ?? 5;
  const label = spell ? spell.name + (level ? ' · Level ' + level : '') : 'Help';
  let choices = fight.combatants.flatMap((c, i): TargetChoice[] => {
    if (
      c.side !== (spell?.healing ? 'party' : 'foes') ||
      c.status === 'fled' ||
      (!spell?.healing && c.status !== 'fighting')
    )
      return [];
    const target = view.creatures.find((t) => t.entityId === c.creatureId);
    if (!target || (slot && i + 1 !== Number(slot[2]))) return [];
    const name = target.name.toLowerCase();
    if (noun) {
      if (['me', 'myself', 'self'].includes(noun)) {
        if (c.creatureId !== turn.creatureId) return [];
      } else if (
        !(spell?.healing ? ['ally', 'friend'] : ['it', 'foe', 'enemy']).includes(noun) &&
        !(' ' + name).endsWith(' ' + noun) &&
        !name.startsWith(noun + ' ')
      )
        return [];
    }
    const feet = separation(actor, target);
    return [
      {
        name: target.name,
        slot: i + 1,
        feet,
        problem:
          feet !== undefined && feet > range
            ? label + ' reaches ' + range + ' ft. Target is ' + feet + ' ft away.'
            : spell?.targets && !spell.targets.includes(target.entityId)
              ? 'Out of range or blocked.'
              : undefined,
        command: spell
          ? castCommand(turn, spell, level, target.entityId)
          : {
              type: 'CombatAction',
              payload: { ...payload, action: 'help', targetId: target.entityId },
            },
      },
    ];
  });
  if (!choices.length)
    return wait(
      'No matching visible ' +
        (spell?.healing ? 'party member.' : 'foe. Check the initiative order.'),
    );
  if (nearest && choices.every((c) => c.feet !== undefined)) {
    const min = Math.min(...choices.map((c) => c.feet!));
    choices = choices.filter((c) => c.feet === min);
  }
  if (choices.length > 1 || !subject)
    return { kind: 'combat', choices, label: 'Choose a target for ' + label + '.' };
  const choice = choices[0]!;
  return choice.problem
    ? wait(choice.problem)
    : {
        kind: 'combat',
        label: label + ' → ' + choice.name + ' · ' + choice.slot,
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
): CombatOrder | undefined {
  const line = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!]$/, '')
    .replace(/’/g, "'")
    .replace(/^aldric,? (?:please )?/, '')
    .replace(/^i(?:'d| would) like to cast /, 'cast ')
    .replace(/^(.*?cast(?:ing)? .+?), targeting /, '$1 targeting ')
    .replace(
      / (?:number |slot )?(one|two|three|four|five|six|seven|eight|nine)(?=$| at level )/g,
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
  const dash = /^(?:dash|(?:take|use) (?:the )?dash action)$/.test(line);
  const end = /^end (?:my |the )?turn$/.test(line);
  const attack =
    /^(attack|shoot|stab|strike|hit) (?:the )?(?:(nearest|closest) )?([\p{L}\d #·'-]+?)(?: with (?:my |the )?([\p{L} '-]+))?$/u.exec(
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
  if (!dash && !end && !attack) return;
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const turn = fight.turn;
  if (fight.roll) return wait('Finish the pending roll first.');
  if (!turn?.yours) return wait('Wait for your turn.');
  const payload = { characterId: turn.creatureId, turnId: turn.turnId };
  if (end) return { kind: 'combat', label: 'End turn', command: { type: 'EndTurn', payload } };
  if (dash)
    return turn.actionUsed
      ? wait('Action spent. Move or end your turn.')
      : { kind: 'combat', label: 'Dash', command: { type: 'CombatDash', payload } };
  if (!attack) return;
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
    return [{ creature, number: index + 1, feet: separation(actor, creature) }];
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
  const attacks = fight.attacks.filter(
    (a) =>
      (!weapon || a.name.toLowerCase() === weapon) &&
      (verb !== 'shoot' || a.type === 'ranged') &&
      (verb !== 'stab' || a.type === 'melee'),
  );
  const choice = attacks.length === 1 ? attacks[0] : attacks.find((a) => a.attackId === selected);
  if (turn.actionUsed) return wait('Action spent. Move or end your turn.');
  if (!choice) return wait('Choose a weapon from the combat panel or name it after “with”.');
  const fixed =
    attacks.length === 1 && fight.attacks.length > 1 ? { fixedWeapon: choice.attackId } : {};
  const choices = matches.map(({ creature, number, feet }): TargetChoice => ({
    name: creature.name,
    slot: number,
    feet,
    problem: reachHint(choice, feet),
    command: {
      type: 'CombatAttack',
      payload: { ...payload, targetId: creature.entityId, attackId: choice.attackId },
    },
  }));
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
    label: choice.name + ' → ' + target.name + ' · ' + target.slot,
    command: target.command,
  };
}

type CombatItem = Extract<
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
  const kept = dice.kept.join(' + ');
  const mod =
    dice.modifierTotal === 0
      ? ''
      : dice.modifierTotal > 0
        ? ` + ${dice.modifierTotal}`
        : ` − ${-dice.modifierTotal}`;
  const rolled =
    dice.rawDice.length > dice.kept.length
      ? ` (rolled ${dice.rawDice.map((d) => d.value).join(', ')})`
      : '';
  const how = dice.method === 'manual' ? ', own dice' : dice.initiatedBy === 'system' ? '' : '';
  return `${kept}${mod} = ${dice.total}${rolled}${how}`;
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
      return `${nameOf(item.attackerId)} attacks ${nameOf(item.targetId)} with ${item.attackName}${edge}: ${diceText(item.dice)}${ac}, ${result}`;
    }
    case 'combat-action':
      return (
        nameOf(item.creatureId) +
        ' ' +
        item.label +
        (item.targetId ? ' → ' + nameOf(item.targetId) : '') +
        '.'
      );
    case 'damage': {
      const how = item.dice ? ` (${diceText(item.dice)})` : '';
      const down = item.down ? ` ${nameOf(item.targetId)} goes down.` : '';
      return `${nameOf(item.targetId)} takes ${item.amount} ${item.damageType} damage${how}.${down}`;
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
      return roll.attackName + ' healing for ' + name(roll.targetId);
    case 'damage':
      return `${roll.attackName ?? ''} damage${roll.spell?.half ? ' (Potent Cantrip, half damage)' : ''}${roll.critical ? ' (Critical Hit: dice doubled)' : ''}`.trim();
  }
}

export interface CombatantRow {
  readonly creatureId: string;
  readonly name: string;
  readonly side: 'party' | 'foes';
  readonly initiative: number | undefined;
  readonly feet: number | undefined;
  readonly status: 'fighting' | 'down' | 'fled';
  readonly health: 'unhurt' | 'hurt' | 'bloodied' | 'down';
  readonly hitPoints: { readonly current: number; readonly maximum: number } | undefined;
  readonly armorClass: number | undefined;
  readonly active: boolean;
  readonly yours: boolean;
}

export interface CombatModel {
  readonly encounter: ReadonlySignal<EncounterView | undefined>;
  readonly rows: ReadonlySignal<readonly CombatantRow[]>;
  /** The line under the title: whose turn, or what everyone is waiting for. */
  readonly status: ReadonlySignal<string>;
  /** Your character whose turn it is, when it is your turn and nothing is waiting to be rolled. */
  readonly yourTurn: ReadonlySignal<string | undefined>;
  /** The attack a click on a foe uses: the one chosen, else the first. */
  readonly attackId: ReadonlySignal<string | undefined>;
  readonly chooseAttack: (attackId: string) => void;
  /** Foes you could attack now (the session checks reach). */
  readonly targets: ReadonlySignal<readonly { readonly id: string; readonly name: string }[]>;
  /** A visible hostile creature and no fight yet: you may start one. */
  readonly canStart: ReadonlySignal<boolean>;
  readonly isHost: ReadonlySignal<boolean>;
  readonly start: () => void;
  readonly attack: (targetId: string, weaponId?: string) => void;
  readonly act: (command: Extract<CommandInput, { type: 'CombatAction' }>) => void;
  readonly dash: () => void;
  readonly endTurn: () => void;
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

  const rows = computed<readonly CombatantRow[]>(() => {
    const current = encounter.value;
    if (!current) return [];
    const creatures = view()?.creatures;
    const actor = creatures?.find((c) => c.entityId === current.turn?.creatureId);
    return current.combatants.map((c) => ({
      feet:
        current.turn?.yours && current.turn.creatureId !== c.creatureId
          ? separation(
              actor,
              creatures?.find((t) => t.entityId === c.creatureId),
            )
          : undefined,
      creatureId: c.creatureId,
      name: nameOf(c.creatureId),
      side: c.side,
      initiative: c.initiative,
      status: c.status,
      health: c.health,
      hitPoints: c.hitPoints,
      armorClass: c.armorClass,
      active: current.turn?.creatureId === c.creatureId,
      yours: mine(c.creatureId),
    }));
  });

  const yourTurn = computed(() => {
    const current = encounter.value;
    if (!current?.turn?.yours || current.roll) return undefined;
    return current.turn.creatureId;
  });

  const attackId = computed(() => {
    const attacks = encounter.value?.attacks ?? [];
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
    const turn = current.turn;
    if (!turn) return '';
    if (turn.yours) {
      const action = turn.actionUsed ? 'action used' : 'action ready';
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
    status,
    yourTurn,
    attackId,
    chooseAttack(id) {
      chosenAttack.value = id;
    },
    targets,
    canStart,
    isHost: computed(() => view()?.you.isHost ?? false),
    start() {
      const characterId = ownCharacter();
      if (characterId) deps.submit({ type: 'StartEncounter', payload: { characterId } });
    },
    attack(targetId, weaponId) {
      const characterId = yourTurn.value;
      const chosen = weaponId ?? attackId.value;
      const current = encounter.value;
      const turnId = current?.turn?.turnId;
      const weapon = current?.attacks.find((a) => a.attackId === chosen);
      const target = rows.value.find(
        (r) => r.creatureId === targetId && r.side === 'foes' && r.status === 'fighting',
      );
      if (!characterId || !weapon || !target || !turnId || current?.turn?.actionUsed) return;
      const problem = reachHint(weapon, target.feet);
      if (problem) {
        deps.ui.notify(problem);
        return;
      }
      // The turn id binds the choice to this turn: sent late, it is refused, not replayed.
      deps.submit({
        type: 'CombatAttack',
        payload: { characterId, targetId, attackId: weapon.attackId, turnId },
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
    stop() {
      const current = encounter.value;
      if (current)
        deps.submit({ type: 'EndEncounter', payload: { encounterId: current.encounterId } });
    },
  };
}
